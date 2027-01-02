package pl.przepisy.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;

public class WynikInstalacji extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        int stan = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        int numer = i.getIntExtra("numer", 0);
        if (stan == PackageInstaller.STATUS_SUCCESS) {
            Aktualizacje.zapisz(c, "");
        } else if (stan == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Aktualizacje.zapisz(c, numer + ": nie zatwierdzono instalacji w oknie systemowym");
            Intent pytanie = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (pytanie != null && Aktualizacje.widoczna) c.startActivity(pytanie.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else {
            Aktualizacje.zapisz(c, numer + ": błąd " + stan + " " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE));
            Aktualizacje.pokazTeraz();
        }
    }
}
