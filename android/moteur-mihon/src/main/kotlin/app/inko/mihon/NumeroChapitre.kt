package app.inko.mihon

/**
 * Le numéro d'un chapitre, lu dans son titre quand l'extension ne le donne pas.
 *
 * Repris de `ChapterRecognition` de Mihon (Apache License 2.0), pour qu'une
 * même série porte les mêmes numéros ici, sur le PC et dans Mihon.
 */
internal object NumeroChapitre {
    private const val NOMBRE = """([0-9]+)(\.[0-9]+)?(\.?[a-z]+)?"""
    private val apresCh = Regex("""(?<=ch\.) *$NOMBRE""")
    private val nombre = Regex(NOMBRE)
    private val aRetirer = Regex("""\b(?:v|ver|vol|version|volume|season|s)[^a-z]?[0-9]+""")
    private val espaceAvantSupplement = Regex("""\s(?=extra|special|omake)""")

    /** @return le numéro donné s'il existe (-2 : hors numérotation), sinon celui du titre, sinon -1. */
    fun lire(
        serie: String,
        chapitre: String,
        donne: Float,
    ): Float {
        if (donne == -2f || donne > -1f) return donne
        val nom = chapitre.lowercase().replace(serie.lowercase(), "").trim().replace(',', '.').replace('-', '.').replace(espaceAvantSupplement, "")
        val trouves = nombre.findAll(nom).toList()
        if (trouves.isEmpty()) return donne
        if (trouves.size > 1) {
            val reste = aRetirer.replace(nom, "")
            (apresCh.find(reste) ?: nombre.find(reste))?.let { return valeur(it) }
        }
        return valeur(trouves.first())
    }

    private fun valeur(m: MatchResult): Float = (m.groupValues[1].toDouble() + decimale(m.groupValues[2], m.groupValues[3])).toFloat()

    private fun decimale(
        chiffres: String,
        lettres: String,
    ): Double {
        if (chiffres.isNotEmpty()) return chiffres.toDouble()
        if ("extra" in lettres) return 0.99
        if ("omake" in lettres) return 0.98
        if ("special" in lettres) return 0.97
        // « 5a » vaut 5.1, « 5b » vaut 5.2.
        val seule = lettres.trimStart('.').singleOrNull() ?: return 0.0
        return (seule - 'a' + 1).takeIf { it < 10 }?.div(10.0) ?: 0.0
    }
}
