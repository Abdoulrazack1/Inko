package app.inko.mihon

import android.content.Context
import eu.kanade.tachiyomi.network.interceptor.VerificationDemandee
import eu.kanade.tachiyomi.source.model.SManga
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.util.Date
import java.util.TimeZone

/**
 * Entre l'app, en Java, et le moteur : des actions et du JSON d'un côté, des
 * images de l'autre. L'app n'a rien d'autre à connaître.
 */
object Pont {
    /** Les images des extensions, demandées par la page sous cette adresse (ImagesSources). */
    const val IMAGES = "/_inko_mihon_/"

    interface Rappel {
        fun fini(reponse: JSONObject)

        fun rate(message: String)
    }

    private val portee = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    @JvmStatic
    fun demander(
        contexte: Context,
        action: String,
        a: JSONObject,
        rappel: Rappel,
    ) {
        portee.launch {
            val r =
                try {
                    Result.success(repondre(Moteur.de(contexte), action, a))
                } catch (e: Throwable) {
                    Result.failure(e)
                }
            r.fold(rappel::fini) { e ->
                android.util.Log.w("Inko", "Extensions Mihon : $action", e)
                val verif = generateSequence(e) { it.cause }.take(8).firstOrNull { it is VerificationDemandee }
                rappel.rate(verif?.message ?: if (e is IOException) "Le site est injoignable pour l’instant." else e.message?.take(200) ?: "L’extension a échoué.")
            }
        }
    }

    private suspend fun repondre(
        m: Moteur,
        action: String,
        a: JSONObject,
    ): JSONObject {
        when (action) {
            "sources" -> return JSONObject().put("sources", JSONArray(m.installees().flatMap { i -> i.sources.map { fiche(it, i) } }))
            "montrer" -> m.montrer(textes(a.getJSONArray("visibles")).toSet())
            "extensions" -> return extensions(m, a.optBoolean("frais"))
            "installer", "majour" -> m.installer(a.getString("id"), textes(a.optJSONArray("langues")))
            "retirer" -> m.retirer(a.getString("id"))
            "depot" -> {
                m.ajouterDepot(a.getString("url"))
                return extensions(m, false)
            }
            "depotRetirer" -> {
                m.retirerDepot(a.getString("url"))
                return extensions(m, false)
            }
            "reglages" -> return m.reglages(a.getString("source"))
            "regler" -> m.regler(a.getString("source"), a.getJSONObject("valeurs"))
            "page" -> {
                val p = m.page(a.getString("source"), a.getString("type"), a.getInt("page"), a.optString("q"))
                return JSONObject().put("suite", p.hasNextPage).put("series", JSONArray(p.mangas.map(::serie)))
            }
            "fiche" -> return serie(m.fiche(a.getString("source"), a.getString("url")))
            "chapitres" -> return JSONObject().put(
                "chapitres",
                JSONArray(
                    m.chapitres(a.getString("source"), a.getString("url")).map {
                        JSONObject().put("url", it.url).put("nom", it.name).put("numero", it.chapter_number.toString().toDouble())
                            .put("equipe", it.scanlator ?: JSONObject.NULL).put("date", if (it.date_upload > 0) iso(it.date_upload) else JSONObject.NULL)
                    },
                ),
            )
            "pages" -> return JSONObject().put("nombre", m.pages(a.getString("source"), a.getString("serie"), a.getString("chapitre")))
            else -> error("Action inconnue.")
        }
        return JSONObject()
    }

    private suspend fun extensions(
        m: Moteur,
        frais: Boolean,
    ): JSONObject {
        val la = m.installees().associateBy { it.id }
        val depots = m.depots()
        val noms = depots.associate { it.url to it.nom }
        // Deux dépôts proposent la même extension : la plus récente, sauf si l'autre est déjà installée.
        val offertes =
            m.proposees(frais).groupBy { it.id }.values.map { memes ->
                memes.filter { it.depot == la[it.id]?.depot }.ifEmpty { memes }.maxBy { it.code }
            }
        val vues = offertes.map { it.id }.toSet()
        val lignes =
            offertes.map { p ->
                val i = la[p.id]
                ligne(p.id, p.nom, p.lang, i?.version ?: p.version, p.contenu, noms[p.depot]).put("icone", p.icone)
                    .put("installee", i != null).put("maj", i != null && p.code > i.code).put("obsolete", false)
            } +
                la.values.filter { it.id !in vues }.map {
                    ligne(it.id, it.nom, it.lang, it.version, it.contenu, noms[it.depot])
                        .put("installee", true).put("maj", false).put("obsolete", noms.containsKey(it.depot))
                }
        return JSONObject()
            .put("depots", JSONArray(depots.map { JSONObject().put("nom", it.nom).put("url", it.url).put("cle", it.cle) }))
            .put("extensions", JSONArray(lignes.sortedBy { it.getString("nom").lowercase() }))
    }

    private fun ligne(
        id: String,
        nom: String,
        lang: String,
        version: String,
        contenu: String,
        depot: String?,
    ) = JSONObject().put("id", id).put("nom", nom).put("lang", lang).put("version", version).put("contenu", contenu).put("depot", depot.orEmpty())

    private fun fiche(
        s: Moteur.Fiche,
        i: Moteur.Installee,
    ) = JSONObject().put("id", s.id).put("nom", s.nom).put("lang", s.lang).put("recents", s.recents).put("adresse", s.adresse)
        .put("visible", s.visible).put("contenu", i.contenu).put("version", i.version)

    /** Mihon affiche les descriptions en Markdown, Inko en texte : le gras et les liens perdent leurs marques. */
    internal fun sansMarques(t: String) = t.replace(Regex("""\[([^\]\n]+)\]\(https?://[^)\s]+\)"""), "$1").replace(Regex("""\*\*([^*\n]+)\*\*"""), "$1")

    private fun serie(s: SManga) =
        JSONObject().put("url", s.url).put("titre", s.title).put("couverture", s.thumbnail_url ?: JSONObject.NULL)
            .put("auteur", listOfNotNull(s.author, s.artist).filter { it.isNotBlank() }.distinct().joinToString(", "))
            .put("description", sansMarques(s.description.orEmpty())).put("genres", JSONArray(s.getGenres().orEmpty()))
            .put("statut", STATUTS[s.status] ?: JSONObject.NULL)

    private val STATUTS =
        mapOf(
            SManga.ONGOING to "ongoing",
            SManga.COMPLETED to "completed",
            SManga.PUBLISHING_FINISHED to "completed",
            SManga.ON_HIATUS to "hiatus",
            SManga.CANCELLED to "cancelled",
        )

    private fun textes(a: JSONArray?): List<String> = if (a == null) emptyList() else (0 until a.length()).map { a.getString(it) }

    private fun iso(t: Long) =
        java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.ROOT).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(t))

    // ── Images ──────────────────────────────────────────────

    /**
     * `couverture/<source>/<adresse>` ou `page/<source>/<série>/<chapitre>/<n>`,
     * les adresses en base64url. Bloque : à appeler hors du fil de l'écran.
     */
    @JvmStatic
    @Throws(IOException::class)
    fun image(
        contexte: Context,
        chemin: String,
    ): Response {
        val b = chemin.removePrefix(IMAGES).split('/')
        val m = Moteur.de(contexte)
        return try {
            runBlocking {
                when (b[0]) {
                    "couverture" -> m.couverture(b[1], clair(b[2]))
                    "page" -> m.image(b[1], clair(b[2]), clair(b[3]), b[4].toInt())
                    else -> error("Image inconnue.")
                }
            }
        } catch (e: IOException) {
            throw e
        } catch (e: Throwable) {
            throw IOException(e.message, e)
        }
    }

    private fun clair(b: String) = String(android.util.Base64.decode(b, android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP), Charsets.UTF_8)
}
