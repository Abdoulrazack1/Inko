package eu.kanade.tachiyomi.network

import android.content.Context
import android.os.Build
import android.util.Log
import android.webkit.CookieManager
import android.webkit.WebSettings
import eu.kanade.tachiyomi.network.interceptor.CloudflareInterceptor
import eu.kanade.tachiyomi.network.interceptor.UncaughtExceptionInterceptor
import eu.kanade.tachiyomi.network.interceptor.UserAgentInterceptor
import okhttp3.Cache
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.OkHttpClient
import org.conscrypt.Conscrypt
import java.io.File
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager

/**
 * Le client réseau que les extensions demandent. Écrit pour Inko : il ne contient
 * rien pour passer les vérifications anti-robot. Un site qui refuse reste refusé,
 * sauf si la personne ouvre elle-même le site dans l'app : les cookies sont partagés.
 */
class NetworkHelper(context: Context) {
    val cookieJar: CookieJar = CookiesWebView()

    private val agent: String by lazy {
        runCatching { WebSettings.getDefaultUserAgent(context) }.getOrNull()
            ?: "Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"
    }

    fun defaultUserAgentProvider(): String = agent

    val client: OkHttpClient by lazy {
        OkHttpClient
            .Builder()
            .cookieJar(cookieJar)
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .callTimeout(2, TimeUnit.MINUTES)
            .cache(Cache(File(context.cacheDir, "mihon-reseau"), 5L * 1024 * 1024))
            .addInterceptor(UncaughtExceptionInterceptor())
            .addInterceptor(UserAgentInterceptor(::defaultUserAgentProvider))
            .addInterceptor(CloudflareInterceptor())
            .apply { tls13() }
            .build()
    }

    /** Des extensions anciennes le demandent encore sous ce nom : c'est le même. */
    @Deprecated("Le client ordinaire")
    @Suppress("unused")
    val cloudflareClient: OkHttpClient get() = client
}

/** Android 8 et 9 ne parlent pas TLS 1.3, et MangaDex n'accepte plus que lui (voir aussi Tls13.java). */
private fun OkHttpClient.Builder.tls13() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) return
    try {
        // Les certificats reconnus restent ceux du téléphone.
        val certificats = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply { init(null as KeyStore?) }
        val confiance = certificats.trustManagers.filterIsInstance<X509TrustManager>().first()
        val contexte = SSLContext.getInstance("TLS", Conscrypt.newProvider()).apply { init(null, arrayOf(confiance), null) }
        sslSocketFactory(contexte.socketFactory, confiance)
    } catch (e: LinkageError) {
        Log.w("Inko", "TLS 1.3 indisponible", e)
    }
}

/** Les cookies de la WebView, pour qu'une session ouverte dans l'app serve aussi ici. */
private class CookiesWebView : CookieJar {
    private val cookies: CookieManager? by lazy { runCatching { CookieManager.getInstance() }.getOrNull() }

    override fun saveFromResponse(
        url: HttpUrl,
        cookies: List<Cookie>,
    ) {
        cookies.forEach { this.cookies?.setCookie(url.toString(), it.toString()) }
    }

    override fun loadForRequest(url: HttpUrl): List<Cookie> =
        this.cookies?.getCookie(url.toString())?.split(";")?.mapNotNull { Cookie.parse(url, it) }.orEmpty()
}
