package app.inko.mobile;

import android.app.Application;

/**
 * Le tout premier code du processus, que ce soit pour l'écran, un widget ou un
 * travail de fond : les connexions HTTPS y sont réglées une fois pour tous.
 */
public class InkoApplication extends Application {

    @Override
    public void onCreate() {
        super.onCreate();
        Tls13.installer(this);
    }
}
