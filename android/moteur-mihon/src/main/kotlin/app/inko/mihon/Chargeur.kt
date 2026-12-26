package app.inko.mihon

import android.content.Context
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.os.Build
import dalvik.system.PathClassLoader
import eu.kanade.tachiyomi.source.CatalogueSource
import eu.kanade.tachiyomi.source.Source
import eu.kanade.tachiyomi.source.SourceFactory
import java.io.File
import java.security.MessageDigest

/**
 * Lire l'APK d'une extension et charger ses sources, sans l'installer dans Android.
 * Rien n'est chargé avant que le nom et la signature aient été vérifiés.
 */
internal class Chargeur(
    private val contexte: Context,
) {
    /** @return les informations de l'APK, si c'est bien l'extension attendue, signée par la clé de son dépôt. */
    @Suppress("DEPRECATION")
    fun verifier(
        apk: File,
        id: String,
        cle: String,
    ): PackageInfo {
        var quoi = PackageManager.GET_META_DATA or PackageManager.GET_CONFIGURATIONS or PackageManager.GET_SIGNATURES
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) quoi = quoi or PackageManager.GET_SIGNING_CERTIFICATES
        val info = contexte.packageManager.getPackageArchiveInfo(apk.path, quoi) ?: error("Ce fichier n’est pas une extension.")
        check(info.packageName == id) { "Ce fichier n’est pas l’extension attendue." }
        val lib = info.versionName.orEmpty().substringBeforeLast('.').toDoubleOrNull() ?: 0.0
        check(lib in LIB_MIN..LIB_MAX) { "Cette extension demande une version d’Inko plus récente." }
        check(info.reqFeatures.orEmpty().any { it.name == "tachiyomi.extension" }) { "Ce fichier n’est pas une extension." }
        // Une clé qui a changé porte aussi l'ancienne : l'une des deux suffit.
        val certificats =
            (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.signingInfo?.let { if (it.hasMultipleSigners()) it.apkContentsSigners else it.signingCertificateHistory }
            } else {
                null
            }) ?: info.signatures
        check(certificats.orEmpty().any { empreinte(it.toByteArray()) == cle.lowercase() }) { "La signature de cette extension n’est pas celle de son dépôt : elle n’a pas été installée." }
        return info
    }

    fun charger(
        apk: File,
        info: PackageInfo,
    ): List<CatalogueSource> {
        val classes = info.applicationInfo?.metaData?.getString("tachiyomi.extension.class") ?: error("Cette extension n’annonce aucune source.")
        val chargeur = EnfantDabord(apk.path, contexte.classLoader)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) synchronized(gardes) { gardes.add(chargeur) }
        return classes.split(';').map { it.trim() }.filter { it.isNotEmpty() }.flatMap { nom ->
            val classe = if (nom.startsWith(".")) info.packageName + nom else nom
            when (val o = Class.forName(classe, false, chargeur).getDeclaredConstructor().newInstance()) {
                is Source -> listOf(o)
                is SourceFactory -> o.createSources()
                else -> error("Source inconnue : $classe")
            }
        }.filterIsInstance<CatalogueSource>()
    }

    private fun empreinte(octets: ByteArray) = MessageDigest.getInstance("SHA-256").digest(octets).joinToString("") { "%02x".format(it) }

    /** Une extension apporte parfois sa version d'une bibliothèque : la sienne passe avant celle d'Inko. */
    private class EnfantDabord(
        chemin: String,
        parent: ClassLoader,
    ) : PathClassLoader(chemin, null, parent) {
        private val systeme: ClassLoader? = getSystemClassLoader()

        override fun loadClass(
            nom: String,
            resoudre: Boolean,
        ): Class<*> {
            findLoadedClass(nom)?.let { return it }
            systeme?.let { s -> try { return s.loadClass(nom) } catch (e: ClassNotFoundException) { /* suivant */ } }
            return try { findClass(nom) } catch (e: ClassNotFoundException) { super.loadClass(nom, resoudre) }
        }
    }

    companion object {
        /**
         * Android 8 s'arrête net (« GC tried to mark invalid reference ») quand il
         * jette les classes d'une extension retirée puis en charge une autre. On les
         * garde jusqu'à la fermeture de l'app : quelques Mo, et seulement là.
         */
        private val gardes = mutableListOf<ClassLoader>()

        const val LIB_MIN = 1.3
        const val LIB_MAX = 1.6
    }
}
