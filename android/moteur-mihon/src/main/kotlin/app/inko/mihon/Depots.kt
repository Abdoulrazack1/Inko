package app.inko.mihon

import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.awaitSuccess
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.protobuf.ProtoBuf
import kotlinx.serialization.protobuf.ProtoNumber
import okhttp3.OkHttpClient
import java.util.zip.GZIPInputStream

/** Un dépôt ajouté par la personne. `cle` : l'empreinte du certificat qui signe ses extensions. */
@Serializable
data class Depot(
    val url: String,
    val nom: String,
    val cle: String,
)

/** Ce qu'un dépôt propose. `contenu` : « sur », « mixte » ou « adulte ». */
data class Proposee(
    val id: String,
    val nom: String,
    val lang: String,
    val version: String,
    val code: Long,
    val lib: String,
    val contenu: String,
    val apk: String,
    val icone: String,
    val depot: String,
)

/**
 * Les dépôts d'extensions, dans leurs deux formes : `index.pb` (Mihon récent) et
 * `index.min.json` avec `repo.json` à côté (tous les autres). La page Sources ajoute celui de Mihon.
 */
@OptIn(ExperimentalSerializationApi::class)
internal class Depots(
    private val client: () -> OkHttpClient,
) {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }

    suspend fun lire(url: String): Pair<Depot, List<Proposee>> {
        require(url.startsWith("https://")) { "L’adresse d’un dépôt commence par https://." }
        val octets = telecharger(url)
        return when (octets.firstOrNull()?.toInt()?.toChar()) {
            '[' -> ancien(url, url.removeSuffix("/index.min.json").also { require(it != url) { INCONNU } }, octets)
            '{' ->
                runCatching { json.decodeFromString<AncienDepot>(octets.decodeToString()) }.getOrNull()?.let { r ->
                    r.suivant?.let { require(it != url) { INCONNU }; return lire(it) }
                    val base = url.substringBeforeLast('/')
                    ancien("$base/index.min.json", base, telecharger("$base/index.min.json"))
                } ?: recent(url, json.decodeFromString<Index>(octets.decodeToString()))
            else -> recent(url, ProtoBuf.decodeFromByteArray(Index.serializer(), octets))
        }
    }

    private suspend fun ancien(
        url: String,
        base: String,
        octets: ByteArray,
    ): Pair<Depot, List<Proposee>> {
        val meta = json.decodeFromString<AncienDepot>(telecharger("$base/repo.json").decodeToString()).meta
        val liste = json.decodeFromString<List<AncienneExtension>>(octets.decodeToString())
        return Depot(url, meta.nom, meta.cle.lowercase()) to
            liste.map {
                Proposee(
                    it.pkg, it.nom.removePrefix("Tachiyomi: "), langue(listOf(it.lang)), it.version, it.code, it.version.substringBeforeLast('.'),
                    if (it.nsfw == 1) "adulte" else "sur", "$base/apk/${it.apk}", "$base/icon/${it.pkg}.png", url,
                )
            }
    }

    private suspend fun recent(
        url: String,
        index: Index,
    ): Pair<Depot, List<Proposee>> {
        val liste =
            index.liste ?: index.adresseListe?.let {
                val octets = telecharger(it)
                if (octets.firstOrNull() == '{'.code.toByte()) json.decodeFromString<Liste>(octets.decodeToString()) else ProtoBuf.decodeFromByteArray(Liste.serializer(), octets)
            } ?: error(INCONNU)
        return Depot(url, index.nom, index.cle.lowercase()) to
            liste.extensions.map { e ->
                val contenu = when (e.contenu) { Contenu.SUR, Contenu.INCONNU -> "sur"; Contenu.MIXTE -> "mixte"; Contenu.ADULTE -> "adulte" }
                Proposee(e.pkg, e.nom, langue(e.sources.map { it.lang }), e.version, e.code, e.lib, contenu, e.fichiers.apk, e.fichiers.icone, url)
            }
    }

    private fun langue(langues: List<String>) = langues.distinct().singleOrNull()?.takeIf { it != "all" } ?: "multi"

    private suspend fun telecharger(url: String): ByteArray {
        val octets = client().newCall(GET(url)).awaitSuccess().use { it.body.bytes() }
        val gzip = octets.size > 2 && octets[0] == 0x1f.toByte() && octets[1] == 0x8b.toByte()
        return if (gzip) GZIPInputStream(octets.inputStream()).use { it.readBytes() } else octets
    }

    @Serializable
    private data class Index(
        @ProtoNumber(1) @SerialName("name") val nom: String,
        @ProtoNumber(3) @SerialName("signingKey") val cle: String,
        @ProtoNumber(101) @SerialName("extensionList") val liste: Liste? = null,
        @ProtoNumber(102) @SerialName("extensionListUrl") val adresseListe: String? = null,
    )

    @Serializable
    private data class Liste(
        @ProtoNumber(1) val extensions: List<Extension> = emptyList(),
    )

    @Serializable
    private data class Extension(
        @ProtoNumber(1) @SerialName("name") val nom: String,
        @ProtoNumber(2) @SerialName("packageName") val pkg: String,
        @ProtoNumber(3) @SerialName("resources") val fichiers: Fichiers,
        @ProtoNumber(4) @SerialName("extensionLib") val lib: String,
        @ProtoNumber(5) @SerialName("versionCode") val code: Long,
        @ProtoNumber(6) @SerialName("versionName") val version: String,
        @ProtoNumber(7) @SerialName("contentWarning") val contenu: Contenu = Contenu.INCONNU,
        @ProtoNumber(8) val sources: List<Source> = emptyList(),
    )

    @Serializable
    private data class Fichiers(
        @ProtoNumber(1) @SerialName("apkUrl") val apk: String,
        @ProtoNumber(2) @SerialName("iconUrl") val icone: String = "",
    )

    @Serializable
    private data class Source(
        @ProtoNumber(3) @SerialName("language") val lang: String = "all",
    )

    @Serializable
    private enum class Contenu {
        @ProtoNumber(0) @SerialName("CONTENT_WARNING_UNSPECIFIED") INCONNU,
        @ProtoNumber(1) @SerialName("CONTENT_WARNING_SAFE") SUR,
        @ProtoNumber(2) @SerialName("CONTENT_WARNING_MIXED") MIXTE,
        @ProtoNumber(3) @SerialName("CONTENT_WARNING_NSFW") ADULTE,
    }

    @Serializable
    private data class AncienDepot(
        @SerialName("index_v2") val suivant: String? = null,
        val meta: Meta,
    ) {
        @Serializable
        data class Meta(
            @SerialName("name") val nom: String,
            @SerialName("signingKeyFingerprint") val cle: String,
        )
    }

    @Serializable
    private data class AncienneExtension(
        @SerialName("name") val nom: String,
        val pkg: String,
        val apk: String,
        val lang: String,
        val version: String,
        val code: Long,
        val nsfw: Int = 0,
    )

    companion object {
        const val INCONNU = "Aucun dépôt d’extensions Mihon à cette adresse."
    }
}
