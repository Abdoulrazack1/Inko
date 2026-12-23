package androidx.work;
import java.util.concurrent.TimeUnit;
public class OneTimeWorkRequest {
    public static class Builder {
        public Builder(Class<? extends ListenableWorker> workerClass) {}
        public Builder setConstraints(Constraints c) { return this; }
        public Builder setInitialDelay(long duration, TimeUnit unit) { return this; }
        public OneTimeWorkRequest build() { return new OneTimeWorkRequest(); }
    }
}
