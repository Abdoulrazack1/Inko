package app.inko.mihon

import android.graphics.BitmapFactory
import android.util.Log
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * Une vraie extension, sans PC : dépôt lu, signature vérifiée, sources chargées,
 * une page lue. Le dépôt est donné au lancement, Inko n'en fournit aucun.
 */
@RunWith(AndroidJUnit4::class)
class ExtensionReelleTest {
    private val contexte = InstrumentationRegistry.getInstrumentation().targetContext
    private val args = InstrumentationRegistry.getArguments()
    private val moteur by lazy { Moteur.de(contexte) }
    private val dossier = File(contexte.filesDir, "extensions-mihon")

    @Test
    fun numeroLuDansLeTitre() {
        fun lire(nom: String) = NumeroChapitre.lire("20 Rêves", nom, -1f)
        assertEquals(5f, lire("Ch.5 - Encounter"))
        assertEquals(10.5f, lire("Vol.2 Ch.10.5 - Suite"))
        assertEquals(7f, lire("20 Rêves 7 : Départ"))
        assertEquals(-1f, lire("Oneshot"))
        assertEquals(3f, NumeroChapitre.lire("X", "Ch.9", 3f))
    }

    @Test
    fun parcoursEntier() =
        runBlocking {
            val depot = args.getString("depot").orEmpty()
            assumeTrue("Aucun dépôt donné", depot.isNotEmpty())
            moteur.ajouterDepot(depot)
            val liste = moteur.proposees(false)
            dire("extensions proposées : ${liste.size}")
            assertTrue(liste.size > 100)

            val id = args.getString("extension")!!
            moteur.installer(id, listOf("fr", "en"))
            val source = moteur.installees().single().sources.first { it.lang == "en" }
            assertTrue(moteur.installees().single().sources.none { it.visible && it.lang == "de" })
            dire("source : ${source.nom} (${source.id})")

            // Une clé différente : l'extension est refusée, et rien ne reste.
            val fichier = dossier.listFiles()!!.single { it.name.endsWith(".apk") }
            val refus = runCatching { Chargeur(contexte).verifier(fichier, id, "0".repeat(64)) }
            assertTrue(refus.exceptionOrNull()!!.message!!.contains("signature"))
            assertFalse(fichier.canWrite())

            reglerEtRelire(source.id)

            val series = moteur.page(source.id, "SEARCH", 1, args.getString("recherche")!!).mangas
            dire("résultats : ${series.size}, ${series.first().title}")
            // Toutes les séries n'ont pas de chapitre dans une langue : on prend la première qui se lit.
            val (serie, lisible) = series.take(10).firstNotNullOfOrNull { s -> premierChapitreLisible(source.id, s.url)?.let { s to it } } ?: error("Aucun chapitre lisible")
            val (chapitre, pages) = lisible
            // La page d'une série demande les deux ensemble, et MangaDex refuse deux demandes à la fois.
            val ensemble = async(Dispatchers.IO) { moteur.chapitres(source.id, serie.url) }
            assertTrue(moteur.fiche(source.id, serie.url).title.isNotEmpty())
            ensemble.await()
            val image = moteur.couverture(source.id, serie.thumbnail_url!!).use { it.body.bytes() }
            assertNotNull(BitmapFactory.decodeByteArray(image, 0, image.size))

            dire("pages : $pages")
            val octets = moteur.image(source.id, serie.url, chapitre, 0).use { it.body.bytes() }
            val dessin = BitmapFactory.decodeByteArray(octets, 0, octets.size)
            assertNotNull(dessin)
            dire("première page : ${dessin.width} × ${dessin.height}")

            moteur.retirer(id)
            assertEquals(0, moteur.installees().size)
            assertTrue(dossier.listFiles()!!.none { it.name.endsWith(".apk") })
        }

    /** Les réglages de l'extension se lisent sans écran, se changent, et se retrouvent après rechargement. */
    private suspend fun reglerEtRelire(source: String) {
        val avant = moteur.reglages(source)
        val liste = avant.getJSONArray("reglages")
        dire("réglages : ${liste.length()}")
        val bascule = (0 until liste.length()).map(liste::getJSONObject).firstOrNull { it.getString("type") == "toggle" } ?: return
        val cle = bascule.getString("cle")
        val neuf = !avant.getJSONObject("valeurs").getBoolean(cle)
        moteur.regler(source, JSONObject().put(cle, neuf))
        assertEquals(neuf, moteur.reglages(source).getJSONObject("valeurs").getBoolean(cle))
        assertTrue(runCatching { moteur.regler(source, JSONObject().put(cle, "oui")) }.exceptionOrNull()!!.message!!.contains("refusée"))
        moteur.regler(source, JSONObject().put(cle, !neuf))
        dire("réglage changé puis remis : $cle")
    }

    /** Un échantillon du dépôt, réparti sur toute la liste : combien se chargent vraiment ? */
    @Test
    fun echantillonSeCharge() =
        runBlocking {
            val depot = args.getString("depot").orEmpty()
            assumeTrue("Aucun dépôt donné", depot.isNotEmpty())
            moteur.ajouterDepot(depot)
            val liste = moteur.proposees(false).filter { it.contenu != "adulte" }.sortedBy { it.id }
            val nombre = args.getString("echantillon", "40").toInt()
            val choix = liste.filterIndexed { i, _ -> i % maxOf(1, liste.size / nombre) == 0 }.take(nombre)
            val echecs =
                choix.mapNotNull { p ->
                    runCatching {
                        moteur.installer(p.id)
                        check(moteur.installees().first { it.id == p.id }.sources.isNotEmpty()) { "aucune source" }
                    }.exceptionOrNull()?.let { "${p.id} : ${it.message} ${generateSequence(it.cause) { c -> c.cause }.take(6).joinToString(" < ")}" }.also { moteur.retirer(p.id) }
                }
            echecs.forEach(::dire)
            dire("chargées : ${choix.size - echecs.size} sur ${choix.size}")
            assertTrue(echecs.joinToString("\n"), echecs.size <= choix.size / 20)
        }

    private suspend fun premierChapitreLisible(
        source: String,
        url: String,
    ): Pair<String, Int>? {
        val chapitres = moteur.chapitres(source, url)
        dire("chapitres : ${chapitres.size}")
        for (c in chapitres.asReversed().take(8)) {
            val n = runCatching { moteur.pages(source, url, c.url) }.onFailure { dire("${c.name} : ${it.message}") }.getOrDefault(0)
            if (n > 0) return c.url to n
        }
        return null
    }

    private fun dire(texte: String) {
        Log.i("inko-mihon", texte)
    }
}
