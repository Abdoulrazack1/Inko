package app.inko.mihon

import android.annotation.SuppressLint
import android.app.Application
import androidx.preference.EditTextPreference
import androidx.preference.ListPreference
import androidx.preference.MultiSelectListPreference
import androidx.preference.Preference
import androidx.preference.PreferenceGroup
import androidx.preference.PreferenceManager
import androidx.preference.PreferenceScreen
import androidx.preference.TwoStatePreference
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.ConfigurableSource
import eu.kanade.tachiyomi.source.preferenceKey
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject

/**
 * Les réglages qu'une extension propose pour elle-même : langues, qualité,
 * adresse du site. Elle les décrit avec les écrans d'Android ; Inko les lit sans
 * les afficher, et sa page les montre dans la forme de `reglages-sources.js`.
 */
internal class Reglages(
    private val app: Application,
) {
    suspend fun lire(source: CatalogueSource): JSONObject =
        withContext(Dispatchers.Main) {
            val reglages = JSONArray()
            val valeurs = JSONObject()
            for ((cle, p) in preferences(source)) {
                reglages.put(decrire(cle, p) ?: continue)
                valeurs.put(cle, valeur(p))
            }
            JSONObject().put("reglages", reglages).put("valeurs", valeurs)
        }

    suspend fun ecrire(
        source: CatalogueSource,
        valeurs: JSONObject,
    ) = withContext(Dispatchers.Main) {
        val la = preferences(source)
        // Tout est vérifié avant le premier changement : un refus ne laisse rien à moitié.
        val voulues = la.filterKeys(valeurs::has).map { (cle, p) -> p to (admise(p, valeurs.get(cle)) ?: refus(p)) }
        for ((p, v) in voulues) {
            if (!p.callChangeListener(v)) refus(p)
            poser(p, v)
        }
    }

    // L'écran d'Android est fait pour une page de réglages : sans page, on le crée soi-même.
    @SuppressLint("RestrictedApi")
    private fun preferences(source: CatalogueSource): Map<String, Preference> {
        if (source !is ConfigurableSource) return emptyMap()
        val gestion = PreferenceManager(app).apply { sharedPreferencesName = source.preferenceKey() }
        val ecran: PreferenceScreen = gestion.createPreferenceScreen(app)
        source.setupPreferenceScreen(ecran)
        return aPlat(ecran).mapIndexed { i, p -> "x:${p.key ?: "n$i"}" to p }.filter { (_, p) -> p.isVisible && p.isEnabled }.toMap()
    }

    private fun aPlat(g: PreferenceGroup): List<Preference> =
        (0 until g.preferenceCount).map(g::getPreference).flatMap { if (it is PreferenceGroup) aPlat(it) else listOf(it) }

    private fun decrire(
        cle: String,
        p: Preference,
    ): JSONObject? {
        val type =
            when (p) {
                is TwoStatePreference -> "toggle"
                is ListPreference -> "select"
                is MultiSelectListPreference -> "multi"
                is EditTextPreference -> "texte"
                else -> return null
            }
        val r = JSONObject().put("cle", cle).put("type", type).put("libelle", (p.title ?: p.key ?: "").toString())
        val aide = runCatching { p.summary }.getOrNull()?.toString().orEmpty().trim()
        // Mihon répète souvent la valeur en résumé : le champ la montre déjà.
        val montree = if (p is ListPreference) p.entry?.toString() else valeur(p).toString()
        r.put("aide", if (aide == montree) "" else aide.take(400))
        when (p) {
            is ListPreference -> r.put("options", options(p.entries, p.entryValues))
            is MultiSelectListPreference -> r.put("options", options(p.entries, p.entryValues))
        }
        return r
    }

    private fun options(
        noms: Array<out CharSequence>?,
        valeurs: Array<out CharSequence>?,
    ) = JSONArray(valeurs.orEmpty().mapIndexed { i, v -> JSONObject().put("valeur", v.toString()).put("libelle", (noms?.getOrNull(i) ?: v).toString()) })

    private fun valeur(p: Preference): Any =
        when (p) {
            is TwoStatePreference -> p.isChecked
            is ListPreference -> p.value.orEmpty()
            is MultiSelectListPreference -> JSONArray(p.values.toList())
            is EditTextPreference -> p.text.orEmpty()
            else -> ""
        }

    private fun admise(
        p: Preference,
        v: Any,
    ): Any? =
        when (p) {
            is TwoStatePreference -> v as? Boolean
            is ListPreference -> (v as? String)?.takeIf { p.findIndexOfValue(it) >= 0 }
            is MultiSelectListPreference -> (v as? JSONArray)?.let { a -> (0 until a.length()).map { a.getString(it) }.toSet() }?.takeIf { s -> s.all { p.findIndexOfValue(it) >= 0 } }
            is EditTextPreference -> (v as? String)?.takeIf { it.length <= 2000 }
            else -> null
        }

    @Suppress("UNCHECKED_CAST")
    private fun poser(
        p: Preference,
        v: Any,
    ) {
        when (p) {
            is TwoStatePreference -> p.isChecked = v as Boolean
            is ListPreference -> p.value = v as String
            is MultiSelectListPreference -> p.values = v as Set<String>
            is EditTextPreference -> p.text = v as String
        }
    }

    private fun refus(p: Preference): Nothing = error("Valeur refusée pour « ${p.title ?: p.key} »")
}
