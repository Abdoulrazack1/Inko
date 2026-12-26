package androidx.work;
import android.content.Context;
public abstract class ListenableWorker {
    public ListenableWorker(Context appContext, WorkerParameters params) {}
    public Context getApplicationContext() { return null; }
    public final boolean isStopped() { return false; }
    public void onStopped() {}
    public final com.google.common.util.concurrent.ListenableFuture<Void> setForegroundAsync(ForegroundInfo info) { return null; }
    public static abstract class Result {
        public static Result success() { return null; }
        public static Result retry() { return null; }
        public static Result failure() { return null; }
    }
}
