package app.inko.mobile;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** CNF-10 : la page donne l'empreinte lue dans le QR d'appairage (hub.js). */
@CapacitorPlugin(name = "InkoAncrage")
public class AncragePlugin extends Plugin {

    @PluginMethod
    public void ancrer(PluginCall call) {
        String cle = call.getString("cle"), hote = Tls13.sansCrochets(call.getString("hote"));
        boolean oubli = cle == null;
        if (!oubli && (!cle.matches("[A-Za-z0-9_-]{43}") || hote == null || hote.isEmpty())) {
            call.reject("Empreinte illisible");
            return;
        }
        Tls13.ancrer(getContext(), cle, oubli ? null : hote);
        call.resolve();
    }
}
