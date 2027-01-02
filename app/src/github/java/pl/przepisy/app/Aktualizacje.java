package pl.przepisy.app;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/**
 * Aktualizacje wersji spoza sklepu: sprawdza wydania na GitHubie, pobiera APK przez Wi-Fi
 * i instaluje, gdy aplikacja jest schowana. Podpis APK sprawdza sam Android.
 */
class Aktualizacje {
    private static final String WYDANIE = "https://api.github.com/repos/witek384/Przepisy-app/releases/latest";
    static volatile boolean widoczna;
    private static Aktualizacje ekran;

    private final Activity a;
    private final Consumer<String> powiadom;
    private final ExecutorService praca = Executors.newSingleThreadExecutor();
    private volatile File gotowy;
    private volatile String adres;
    private volatile int nowa;
    private volatile boolean wolne, czekaNaWynik;
    private boolean probowano;
    private long sprawdzono;

    Aktualizacje(Activity a, Consumer<String> powiadom) {
        this.a = a;
        this.powiadom = powiadom;
    }

    void wolne(boolean w) {
        wolne = w;
    }

    void czekaNaWynik(boolean c) {
        czekaNaWynik = c;
    }

    void pokazana() {
        widoczna = true;
        ekran = this;
        pokazWynik(60_000);
        if (System.currentTimeMillis() - sprawdzono < 3_600_000) return;
        sprawdzono = System.currentTimeMillis();
        praca.execute(() -> {
            try {
                sprawdz();
            } catch (Exception e) {
                sprawdzono = 0; // np. brak internetu: spróbujemy przy następnym otwarciu
            }
        });
    }

    /** Wynik ostatniej próby instalacji; pusty opis kasuje zapis. */
    static void zapisz(android.content.Context c, String opis) {
        c.getSharedPreferences("aktualizacja", 0).edit()
                .putString("wynik", opis).putLong("czas", System.currentTimeMillis()).apply();
    }

    static void pokazTeraz() {
        if (widoczna && ekran != null) ekran.pokazWynik(0);
    }

    private void pokazWynik(long minWiek) {
        android.content.SharedPreferences s = a.getSharedPreferences("aktualizacja", 0);
        String wynik = s.getString("wynik", "");
        if (wynik.isEmpty() || System.currentTimeMillis() - s.getLong("czas", 0) < minWiek || a.isFinishing()) return;
        s.edit().clear().apply();
        try {
            // po udanej aktualizacji stary zapis nie ma znaczenia
            int numer = Integer.parseInt(wynik.substring(0, wynik.indexOf(':')));
            if (a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionCode >= numer) return;
        } catch (Exception ignored) {
            return;
        }
        new android.app.AlertDialog.Builder(a).setTitle("Aktualizacja się nie zainstalowała")
                .setMessage("Wersja 1.0." + wynik).setPositiveButton("OK", null).show();
    }

    /** Jak w sklepie: instalacja po cichu, gdy nikt nie patrzy i nic nie jest w trakcie. */
    void schowana() {
        widoczna = false;
        if (gotowy == null || probowano || !wolne || czekaNaWynik || Build.VERSION.SDK_INT < 31
                || !a.getPackageManager().canRequestPackageInstalls()) return;
        probowano = true;
        praca.execute(() -> {
            try {
                if (!widoczna) zainstaluj(gotowy);
            } catch (Exception ignored) {
                // zostaje przycisk na ekranie
            }
        });
    }

    /** Przycisk „Zainstaluj teraz”. */
    void instaluj() {
        if (!a.getPackageManager().canRequestPackageInstalls()) {
            a.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + a.getPackageName())));
            return;
        }
        probowano = true;
        android.widget.Toast.makeText(a, "Przygotowuję aktualizację…", android.widget.Toast.LENGTH_SHORT).show();
        praca.execute(() -> {
            try {
                if (gotowy == null) pobierz();
                zainstaluj(gotowy);
            } catch (Exception e) {
                String opis = "Aktualizacja nieudana: " + e.getMessage();
                a.runOnUiThread(() -> android.widget.Toast.makeText(a, opis, android.widget.Toast.LENGTH_LONG).show());
            }
        });
    }

    private void sprawdz() throws Exception {
        JSONObject w;
        try (InputStream we = otworz(WYDANIE)) {
            ByteArrayOutputStream b = new ByteArrayOutputStream();
            byte[] bufor = new byte[16384];
            for (int n; (n = we.read(bufor)) > 0; ) b.write(bufor, 0, n);
            w = new JSONObject(new String(b.toByteArray(), StandardCharsets.UTF_8));
        }
        String tag = w.getString("tag_name");
        int numer = Integer.parseInt(tag.substring(tag.lastIndexOf('.') + 1));
        int obecny = a.getPackageManager().getPackageInfo(a.getPackageName(), 0).versionCode;
        File[] stare = a.getCacheDir().listFiles((d, n) -> n.startsWith("aktualizacja-") && !n.equals("aktualizacja-" + numer + ".apk"));
        if (stare != null) for (File f : stare) f.delete();
        if (numer <= obecny) {
            new File(a.getCacheDir(), "aktualizacja-" + numer + ".apk").delete();
            return;
        }
        JSONArray pliki = w.getJSONArray("assets");
        for (int i = 0; i < pliki.length(); i++) {
            String url = pliki.getJSONObject(i).getString("browser_download_url");
            if (url.startsWith("https://") && url.endsWith(".apk")) adres = url;
        }
        if (adres == null) return;
        nowa = numer;
        // pakietu komórkowego nie zużywamy bez pytania
        if (!a.getSystemService(ConnectivityManager.class).isActiveNetworkMetered()) pobierz();
        powiadom.accept("1.0." + numer);
    }

    private void pobierz() throws IOException {
        if (adres == null) throw new IOException("brak pliku do pobrania");
        File cel = new File(a.getCacheDir(), "aktualizacja-" + nowa + ".apk");
        if (!cel.exists()) {
            File czesc = new File(a.getCacheDir(), "aktualizacja-" + nowa + ".apk.czesc");
            try (InputStream we = otworz(adres)) {
                Files.copy(we, czesc.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
            Files.move(czesc.toPath(), cel.toPath(), StandardCopyOption.ATOMIC_MOVE);
        }
        gotowy = cel;
    }

    private static InputStream otworz(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setRequestProperty("User-Agent", "MojePrzepisy");
        if (c.getResponseCode() != 200) throw new IOException("serwer odpowiedział " + c.getResponseCode());
        return c.getInputStream();
    }

    private void zainstaluj(File apk) throws IOException {
        PackageInstaller instalator = a.getPackageManager().getPackageInstaller();
        for (PackageInstaller.SessionInfo s : instalator.getMySessions()) {
            try {
                instalator.abandonSession(s.getSessionId());
            } catch (SecurityException ignored) {
            }
        }
        PackageInstaller.SessionParams p = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        p.setAppPackageName(a.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) p.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        int id = instalator.createSession(p);
        try (PackageInstaller.Session s = instalator.openSession(id)) {
            try (InputStream we = new FileInputStream(apk); OutputStream wy = s.openWrite("apk", 0, apk.length())) {
                byte[] bufor = new byte[65536];
                for (int n; (n = we.read(bufor)) > 0; ) wy.write(bufor, 0, n);
                s.fsync(wy);
            }
            int flagi = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            zapisz(a, nowa + ": instalator nie odpowiedział");
            s.commit(PendingIntent.getBroadcast(a, id, new Intent(a, WynikInstalacji.class).putExtra("numer", nowa), flagi).getIntentSender());
        }
    }
}
