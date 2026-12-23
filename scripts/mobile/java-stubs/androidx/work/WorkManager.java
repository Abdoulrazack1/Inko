package androidx.work;
import android.content.Context;
public abstract class WorkManager {
    public static WorkManager getInstance(Context ctx) { return null; }
    public abstract void enqueueUniquePeriodicWork(String name, ExistingPeriodicWorkPolicy policy, PeriodicWorkRequest work);
    public abstract Operation enqueueUniqueWork(String name, ExistingWorkPolicy policy, OneTimeWorkRequest work);
    public abstract Operation cancelUniqueWork(String name);
}
