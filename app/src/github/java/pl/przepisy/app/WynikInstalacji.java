package pl.przepisy.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

public class WynikInstalacji extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        int stan = i.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (!Aktualizacje.widoczna) return; // przycisk na ekranie pozwoli spróbować ponownie
        if (stan == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent pytanie = i.getParcelableExtra(Intent.EXTRA_INTENT);
            if (pytanie != null) c.startActivity(pytanie.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } else if (stan != PackageInstaller.STATUS_SUCCESS && stan != PackageInstaller.STATUS_FAILURE_ABORTED) {
            Toast.makeText(c, "Aktualizacja nieudana: " + i.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE),
                    Toast.LENGTH_LONG).show();
        }
    }
}
