package app.inko.mobile;

import app.inko.mihon.Pont;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * SRC-13 : les extensions Mihon chargées par le téléphone, sans PC. Tout le
 * travail est dans le module `moteur-mihon` ; ici, seulement le passage entre
 * la page (mihon-telephone.js) et lui.
 */
@CapacitorPlugin(name = "InkoMihon")
public class MihonPlugin extends Plugin {

    @PluginMethod
    public void demander(PluginCall call) {
        JSObject donnees = call.getObject("donnees", new JSObject());
        Pont.demander(getContext(), call.getString("action", ""), donnees, new Pont.Rappel() {
            @Override public void fini(JSONObject reponse) {
                try {
                    call.resolve(JSObject.fromJSONObject(reponse));
                } catch (JSONException e) {
                    call.reject("Réponse illisible.");
                }
            }

            @Override public void rate(String message) { call.reject(message); }
        });
    }
}
