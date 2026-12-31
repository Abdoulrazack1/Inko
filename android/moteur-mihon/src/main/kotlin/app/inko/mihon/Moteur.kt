package app.inko.mihon

import android.app.Application
import android.content.Context
import eu.kanade.tachiyomi.network.GET
import eu.kanade.tachiyomi.network.HttpException
import eu.kanade.tachiyomi.network.JavaScriptEngine
import eu.kanade.tachiyomi.network.NetworkHelper
import eu.kanade.tachiyomi.network.awaitSuccess
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.model.MangasPage
import eu.kanade.tachiyomi.source.model.Page
import eu.kanade.tachiyomi.source.model.SChapter
import eu.kanade.tachiyomi.source.model.SManga
import eu.kanade.tachiyomi.source.online.HttpSource
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.protobuf.ProtoBuf
import okhttp3.Response
import org.json.JSONObject
import uy.kohesive.injekt.Injekt
import uy.kohesive.injekt.api.addSingleton
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/**
 * Les extensions de Mihon, chargées par le téléphone lui-même (SRC-13).
 *
 * Même parcours que sur le PC, sans Suwayomi : la personne ajoute un dépôt,
 * choisit une extension, et ses sources rejoignent le catalogue.
 */
@OptIn(ExperimentalSerializationApi::class)
class Moteur private constructor(
    private val app: Application,
    private val dossier: File,
) {
    @Serializable
    data class Installee(
        val id: String,
        val nom: String,
        val lang: String,
        val version: String,
        val code: Long,
        val contenu: String,
        val depot: String,
        val sources: List<Fiche> = emptyList(),
    )

    /** Une source d'une extension, notée à l'installation : la liste s'affiche sans rien charger. */
    @Serializable
    data class Fiche(
        val id: String,
        val nom: String,
        val lang: String,
        val recents: Boolean,
        val adresse: String,
        val visible: Boolean = true,
    )

    /** Ce qu'il faut retenir d'une série ouverte pour la rouvrir après un redémarrage. */
    @Serializable
    private data class Souvenir(
        val cle: String,
        val titre: String,
        val memo: JsonObject? = null,
    )

    private val reseau = NetworkHelper(app)
    private val chargeur = Chargeur(app)
    private val reglages = Reglages(app)
    private val enCours = ConcurrentHashMap<String, Mutex>()
    private val lecteur = Depots { reseau.client }
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    private val verrou = Mutex()
    private val chargees = ConcurrentHashMap<String, List<CatalogueSource>>()
    private var propositions: Map<String, List<Proposee>> = emptyMap()

    /** Ce qu'une extension 1.6 range avec une série ou un chapitre, et veut retrouver. */
    private val memos = ConcurrentHashMap<String, JsonObject>()
    private val noms = ConcurrentHashMap<String, String>()
    private val souvenirs by lazy {
        object : LinkedHashMap<String, Souvenir>(64, 0.75f, true) {
            override fun removeEldestEntry(e: MutableMap.MutableEntry<String, Souvenir>?) = size > 1500
        }.apply { lire("series.json", ListSerializer(Souvenir.serializer())).forEach { put(it.cle, it) } }
    }

    /** Les pages d'un chapitre ouvert : certaines sources ne donnent l'image qu'au dernier moment. */
    private val pages = object : LinkedHashMap<String, List<Page>>(8, 0.75f, true) {
        override fun removeEldestEntry(e: MutableMap.MutableEntry<String, List<Page>>?) = size > 12
    }

    init {
        Injekt.addSingleton(app)
        Injekt.addSingleton<Context>(app)
        Injekt.addSingleton(reseau)
        Injekt.addSingleton(JavaScriptEngine(app))
        Injekt.addSingleton(json)
        Injekt.addSingleton<ProtoBuf>(ProtoBuf)
    }

    // ── Dépôts ──────────────────────────────────────────────
    fun depots(): List<Depot> = lire("depots.json", ListSerializer(Depot.serializer()))

    suspend fun ajouterDepot(url: String) =
        hors {
            val (depot, liste) =
                try {
                    lecteur.lire(url.trim())
                } catch (e: HttpException) {
                    // L'adresse est peut-être bonne : c'est son site qui a flanché.
                    error(if (e.code == 429 || e.code >= 500) "Le site de ce dépôt ne répond pas pour l’instant. Réessaie dans quelques minutes." else Depots.INCONNU)
                }
            ecrire("depots.json", ListSerializer(Depot.serializer()), depots().filter { it.url != depot.url } + depot)
            propositions = propositions + (depot.url to liste)
        }

    suspend fun retirerDepot(url: String) =
        hors {
            ecrire("depots.json", ListSerializer(Depot.serializer()), depots().filter { it.url != url })
            propositions = propositions - url
        }

    /** Un dépôt injoignable ne cache pas les autres ; aucun ne répond : c'est une erreur. */
    suspend fun proposees(frais: Boolean): List<Proposee> =
        hors {
            var panne: Throwable? = null
            for (d in depots()) {
                if (!frais && propositions.containsKey(d.url)) continue
                try {
                    propositions = propositions + (d.url to lecteur.lire(d.url).second)
                } catch (e: Exception) {
                    panne = e
                }
            }
            if (propositions.isEmpty() && panne != null) throw panne
            propositions.values.flatten()
        }

    // ── Extensions ──────────────────────────────────────────
    fun installees(): List<Installee> = lire("installees.json", ListSerializer(Installee.serializer()))

    /** `langues` : celles à montrer d'une extension qui en a des dizaines ; toutes si aucune ne va. */
    suspend fun installer(
        id: String,
        langues: List<String> = emptyList(),
    ) {
        val p = proposees(false).filter { it.id == id }.maxByOrNull { it.code } ?: error("Extension introuvable dans tes dépôts.")
        hors {
            val cle = depots().first { it.url == p.depot }.cle
            // Une mise à jour vient du même signataire : un autre dépôt ne remplace pas une extension en place.
            installees().firstOrNull { it.id == id }?.let { avant ->
                check(avant.depot == p.depot || depots().none { it.url == avant.depot && it.cle != cle }) { "Cette extension vient d’un autre dépôt. Retire-la d’abord." }
            }
            val provisoire = File(dossier, "provisoire.apk")
            provisoire.delete()
            try {
                reseau.client.newCall(GET(p.apk)).awaitSuccess().use { r ->
                    provisoire.outputStream().use { r.body.byteStream().copyTo(it) }
                }
                val info = chargeur.verifier(provisoire, id, cle)
                // Android 14 refuse de charger un fichier que l'app peut encore modifier.
                provisoire.setReadOnly()
                val i = Installee(id, p.nom, p.lang, p.version, p.code, p.contenu, p.depot)
                val cible = fichier(i)
                cible.delete()
                check(provisoire.renameTo(cible)) { "Plus assez de place pour installer cette extension." }
                val sources =
                    try {
                        chargeur.charger(cible, info)
                    } catch (brut: Throwable) {
                        val e = (brut as? java.lang.reflect.InvocationTargetException)?.targetException ?: brut
                        if (installees().none { fichier(it) == cible }) cible.delete()
                        throw IllegalStateException("Cette extension ne marche pas dans Inko (${e.javaClass.simpleName}).", e)
                    }
                val avant = installees().filter { it.id == id }
                // Une mise à jour garde ce qui était montré ou caché.
                val choix = avant.flatMap { it.sources }.associate { it.id to it.visible }
                val voulue = { lang: String -> lang == "multi" || langues.isEmpty() || lang.substringBefore('-').lowercase() in langues }
                val fiches =
                    sources.map {
                        val lang = if (it.lang == "all") "multi" else it.lang
                        Fiche(it.id.toString(), it.name, lang, it.supportsLatest, (it as? HttpSource)?.let { s -> runCatching { s.baseUrl }.getOrNull() }.orEmpty(), choix[it.id.toString()] ?: voulue(lang))
                    }
                val vues = if (fiches.any { it.visible }) fiches else fiches.map { it.copy(visible = true) }
                ecrire("installees.json", ListSerializer(Installee.serializer()), installees().filter { it.id != id } + i.copy(sources = vues))
                avant.map(::fichier).filter { it != cible }.forEach { it.delete() }
                chargees[id] = sources
            } finally {
                provisoire.delete()
            }
        }
    }

    suspend fun retirer(id: String) =
        hors {
            val partante = installees().filter { it.id == id }
            ecrire("installees.json", ListSerializer(Installee.serializer()), installees().filter { it.id != id })
            chargees.remove(id)
            partante.forEach { fichier(it).delete() }
        }

    // ── Sources ─────────────────────────────────────────────
    /** Montrer ou cacher des sources, sans toucher aux extensions. */
    suspend fun montrer(visibles: Set<String>) =
        hors {
            ecrire("installees.json", ListSerializer(Installee.serializer()), installees().map { i -> i.copy(sources = i.sources.map { it.copy(visible = it.id in visibles) }) })
        }

    private fun sourcesDe(i: Installee): List<CatalogueSource> =
        synchronized(chargees) {
            chargees.getOrPut(i.id) {
                val cle = depots().firstOrNull { it.url == i.depot }?.cle
                // Le fichier est resté dans l'espace privé d'Inko, en lecture seule, depuis sa vérification.
                val info = if (cle != null) chargeur.verifier(fichier(i), i.id, cle) else app.packageManager.getPackageArchiveInfo(fichier(i).path, android.content.pm.PackageManager.GET_META_DATA) ?: error("Extension illisible.")
                chargeur.charger(fichier(i), info)
            }
        }

    private fun source(id: String): CatalogueSource {
        val i = installees().firstOrNull { e -> e.sources.any { it.id == id } } ?: error("Cette source n’est plus installée.")
        return sourcesDe(i).firstOrNull { it.id.toString() == id } ?: error("Cette source n’est plus dans son extension.")
    }

    suspend fun reglages(source: String): JSONObject = demander { reglages.lire(source(source)) }

    suspend fun regler(
        source: String,
        valeurs: JSONObject,
    ) = demander {
        reglages.ecrire(source(source), valeurs)
        // Beaucoup d'extensions lisent leurs réglages une seule fois : la suivante demande les recharge.
        installees().filter { i -> i.sources.any { it.id == source } }.forEach { chargees.remove(it.id) }
        synchronized(pages) { pages.clear() }
    }

    /** `type` : POPULAR, LATEST ou SEARCH. */
    suspend fun page(
        source: String,
        type: String,
        page: Int,
        texte: String,
    ): MangasPage =
        demander {
            val s = source(source)
            when (type) {
                "SEARCH" -> s.getSearchManga(page, texte, s.getFilterList())
                "LATEST" -> s.getLatestUpdates(page)
                else -> s.getPopularManga(page)
            }.also { r -> r.mangas.forEach { memos["$source ${it.url}"] = it.memo; noms["$source ${it.url}"] = it.title } }
        }

    suspend fun fiche(
        source: String,
        url: String,
    ): SManga =
        demander {
            val avant = serie(source, url)
            val m = uneALaFois(source, url) { source(source).getMangaUpdate(avant, emptyList(), fetchDetails = true, fetchChapters = false) }.manga
            // Beaucoup d'extensions ne redonnent que ce que la fiche ajoute.
            runCatching { m.url }.onFailure { m.url = url }
            if (runCatching { m.title }.getOrDefault("").isBlank()) m.title = avant.title
            retenir(source, url, m)
            m
        }

    @Suppress("DEPRECATION")
    suspend fun chapitres(
        source: String,
        url: String,
    ): List<SChapter> =
        demander {
            val s = source(source)
            val m = serie(source, url)
            uneALaFois(source, url) { s.getMangaUpdate(m, emptyList(), fetchDetails = false, fetchChapters = true) }.chapters.distinctBy { it.url }.onEach {
                (s as? HttpSource)?.prepareNewChapter(it, m)
                it.chapter_number = NumeroChapitre.lire(m.title, it.name, it.chapter_number)
                memos["$source ${it.url}"] = it.memo
                noms["$source ${it.url}"] = it.name
            }
        }

    /** @return le nombre de pages du chapitre ; chacune se demande ensuite à `image`. */
    suspend fun pages(
        source: String,
        serie: String,
        chapitre: String,
    ): Int =
        demander {
            val cle = "$source $chapitre"
            // Rouvert depuis l'historique : certaines sources ont besoin de ce que la liste des chapitres disait.
            if (!noms.containsKey(cle)) runCatching { chapitres(source, serie) }
            val c = SChapter.create().apply { url = chapitre; name = noms[cle].orEmpty(); memos[cle]?.let { memo = it } }
            val liste = source(source).getPageList(c)
            synchronized(pages) { pages[cle] = liste }
            liste.size
        }

    suspend fun image(
        source: String,
        serie: String,
        chapitre: String,
        numero: Int,
    ): Response =
        demander {
            val cle = "$source $chapitre"
            if (synchronized(pages) { pages[cle] } == null) pages(source, serie, chapitre)
            val page = synchronized(pages) { pages[cle] }?.getOrNull(numero) ?: error("Page absente.")
            val s = source(source) as? HttpSource ?: error("Source sans images.")
            if (page.imageUrl.isNullOrEmpty()) page.imageUrl = s.getImageUrl(page)
            try {
                s.getImage(page)
            } catch (e: HttpException) {
                // Une adresse d'image vieillit : la liste sera redemandée au prochain essai.
                synchronized(pages) { pages.remove(cle) }
                throw e
            }
        }

    suspend fun couverture(
        source: String,
        url: String,
    ): Response {
        val s = source(source) as? HttpSource ?: error("Source sans images.")
        return withContext(Dispatchers.IO) { s.client.newCall(GET(url, s.headers)).awaitSuccess() }
    }

    // ── Rouages ─────────────────────────────────────────────
    private fun serie(
        source: String,
        url: String,
    ) = SManga.create().apply {
        val cle = "$source $url"
        val s = synchronized(souvenirs) { souvenirs[cle] }
        this.url = url
        title = noms[cle] ?: s?.titre.orEmpty()
        (memos[cle] ?: s?.memo)?.let { memo = it }
    }

    private fun retenir(
        source: String,
        url: String,
        m: SManga,
    ) {
        val s = Souvenir("$source $url", m.title, m.memo.takeIf { it.isNotEmpty() })
        noms[s.cle] = m.title
        memos[s.cle] = m.memo
        synchronized(souvenirs) {
            if (souvenirs[s.cle] == s) return
            souvenirs[s.cle] = s
            ecrire("series.json", ListSerializer(Souvenir.serializer()), souvenirs.values.toList())
        }
    }

    /**
     * Une extension peut refuser deux demandes en même temps sur une série
     * (MangaDex le fait), et la page d'une série demande sa fiche et ses
     * chapitres ensemble : la seconde attend la première.
     */
    private suspend fun <T> uneALaFois(
        source: String,
        url: String,
        quoi: suspend () -> T,
    ): T = enCours.getOrPut("$source $url") { Mutex() }.withLock { quoi() }

    private suspend fun <T> demander(quoi: suspend () -> T): T =
        withContext(Dispatchers.IO) {
            try {
                quoi()
            } catch (e: HttpException) {
                throw IllegalStateException(if (e.code == 403 || e.code == 503) "Le site refuse les applications (${e.code})." else "Le site a répondu par une erreur (${e.code}).", e)
            } catch (e: LinkageError) {
                // Une fonction que Mihon a et qu'Inko n'a pas : la source échoue, pas l'app.
                throw IllegalStateException("Cette extension demande une fonction qu’Inko n’a pas encore.", e)
            } catch (e: UnsupportedOperationException) {
                throw IllegalStateException("Cette source ne sait pas faire cela.", e)
            }
        }

    private suspend fun <T> hors(quoi: suspend () -> T): T = withContext(Dispatchers.IO) { verrou.withLock { quoi() } }

    private fun fichier(i: Installee) = File(dossier, "${i.id}-${i.code}.apk")

    private fun <T> lire(
        nom: String,
        forme: kotlinx.serialization.KSerializer<List<T>>,
    ): List<T> = File(dossier, nom).takeIf { it.exists() }?.let { runCatching { json.decodeFromString(forme, it.readText()) }.getOrNull() }.orEmpty()

    private fun <T> ecrire(
        nom: String,
        forme: kotlinx.serialization.KSerializer<List<T>>,
        valeur: List<T>,
    ) {
        val neuf = File(dossier, "$nom.neuf")
        neuf.writeText(json.encodeToString(forme, valeur))
        check(neuf.renameTo(File(dossier, nom))) { "Écriture impossible." }
    }

    companion object {
        @Volatile private var unique: Moteur? = null

        @JvmStatic
        fun de(contexte: Context): Moteur =
            unique ?: synchronized(this) {
                unique ?: Moteur(contexte.applicationContext as Application, File(contexte.filesDir, "extensions-mihon").apply { mkdirs() }).also { unique = it }
            }
    }
}
