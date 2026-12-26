package eu.kanade.tachiyomi.network.interceptor

import okhttp3.Interceptor
import okhttp3.Response
import java.io.IOException

/** Le site demande une vérification que seul un navigateur, et une personne, peuvent passer. */
class VerificationDemandee(site: String) : IOException("$site demande une vérification anti-robot : Inko ne la contourne pas.")

/**
 * Des extensions exigent que l'app ait un intercepteur de ce nom. Écrit pour
 * Inko : il reconnaît une vérification anti-robot et le dit, sans rien tenter
 * pour la passer.
 */
class CloudflareInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val r = chain.proceed(chain.request())
        if (r.code !in listOf(403, 503) || r.header("cf-mitigated") != "challenge") return r
        r.close()
        throw VerificationDemandee(chain.request().url.host)
    }
}
