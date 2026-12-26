package eu.kanade.tachiyomi

/** Ce que les extensions demandent sur l'app qui les charge (extension-lib 1.3). */
@Suppress("unused")
object AppInfo {
    fun getVersionCode(): Int = 1

    fun getVersionName(): String = "1.0.0"

    fun getSupportedImageMimeTypes(): List<String> = listOf("image/jpeg", "image/png", "image/gif", "image/webp", "image/avif")
}
