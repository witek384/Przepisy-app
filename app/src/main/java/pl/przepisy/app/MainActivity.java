package pl.przepisy.app;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.view.WindowInsetsController;
import android.view.WindowInsets;
import android.view.View;
import android.content.res.Configuration;
import android.content.IntentSender;
import android.util.Base64;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.pdf.PdfRenderer;
import android.net.Uri;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.core.content.FileProvider;
import androidx.exifinterface.media.ExifInterface;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.googlecode.tesseract.android.TessBaseAPI;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

/** Cienka warstwa natywna: pliki, aparat, OCR, pobieranie stron, udostępnianie i kopia zapasowa. */
public class MainActivity extends Activity {
    private static final String ADRES = "https://appassets.local/";
    private static final int APARAT = 1, PLIKI = 2, EKSPORT = 3, IMPORT = 4, KONTO = 5, ZGODA = 6;
    private static final Pattern NAZWA = Pattern.compile("[A-Za-z0-9_-]+\\.[a-z0-9]{1,5}");

    private final ExecutorService praca = Executors.newSingleThreadExecutor();
    private final List<JSONObject> kolejka = new ArrayList<>();
    private WebView web;
    private boolean gotowe;
    private String zdjecie;
    private Aktualizacje aktualizacje;

    @Override
    protected void onCreate(Bundle stan) {
        super.onCreate(stan);
        katalog().mkdirs();
        aktualizacje = new Aktualizacje(this, w -> zdarzenie("aktualizacja", "wersja", w));
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true); // pamięta, które „Co nowego” już było
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.addJavascriptInterface(new Most(), "Android");
        web.setWebChromeClient(new WebChromeClient()); // bez tego nie działają alert i confirm
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return zasob(r.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                // w aplikacji zostaje tylko własna strona, reszta idzie do przeglądarki
                if (r.getUrl().toString().startsWith(ADRES)) return false;
                String s = r.getUrl().getScheme();
                if ("https".equals(s) || "http".equals(s)) {
                    startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl()));
                }
                return true;
            }
        });
        // od Androida 15 treść wchodzi pod paski systemowe
        // (sam WebView ignoruje padding, dlatego jest w ramce)
        FrameLayout ramka = new FrameLayout(this);
        ramka.addView(web);
        ramka.setOnApplyWindowInsetsListener((v, insets) -> {
            if (android.os.Build.VERSION.SDK_INT < 30) {
                v.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                        insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
                return insets.consumeSystemWindowInsets();
            }
            int typy = WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime();
            android.graphics.Insets i = insets.getInsets(typy);
            v.setPadding(i.left, i.top, i.right, i.bottom);
            // zerujemy to, co już uwzględniliśmy, inaczej WebView odejmie miejsce na klawiaturę drugi raz
            return new WindowInsets.Builder(insets).setInsets(typy, android.graphics.Insets.NONE).build();
        });
        setContentView(ramka);
        kolory();
        web.loadUrl(ADRES + "index.html");
        if (stan != null) zdjecie = stan.getString("zdjecie");
        else if ((getIntent().getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) == 0) odbierz(getIntent());
    }

    @Override
    protected void onSaveInstanceState(Bundle stan) {
        super.onSaveInstanceState(stan);
        stan.putString("zdjecie", zdjecie);
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        zdarzenie("wznowiono");
    }

    /** Tło pod paskami systemowymi i kolor ich ikon pasują do jasnego lub ciemnego wyglądu. */
    private void kolory() {
        boolean ciemny = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES && android.os.Build.VERSION.SDK_INT >= 29;
        ((View) web.getParent()).setBackgroundColor(ciemny ? 0xFF0F1115 : 0xFFF4F5F7);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            int jasne = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                    | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(ciemny ? 0 : jasne, jasne);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        kolory();
    }

    @Override
    protected void onStart() {
        super.onStart();
        aktualizacje.pokazana();
    }

    @Override
    protected void onStop() {
        super.onStop();
        aktualizacje.schowana();
    }

    // aparat, wybór plików i logowanie: nie wolno wtedy podmienić aplikacji
    @Override
    public void startActivityForResult(Intent i, int kod, Bundle opcje) {
        aktualizacje.czekaNaWynik(true);
        super.startActivityForResult(i, kod, opcje);
    }

    @Override
    public void startIntentSenderForResult(IntentSender s, int kod, Intent i, int maska, int wartosci, int dodatkowe,
                                           Bundle opcje) throws IntentSender.SendIntentException {
        aktualizacje.czekaNaWynik(true);
        super.startIntentSenderForResult(s, kod, i, maska, wartosci, dodatkowe, opcje);
    }

    // ---- konto Google (tylko dostęp do plików utworzonych przez tę aplikację) ----

    private String konto() {
        return getSharedPreferences("sync", MODE_PRIVATE).getString("konto", "");
    }

    private void popros(boolean interaktywnie) {
        AuthorizationRequest zadanie = AuthorizationRequest.builder()
                .setRequestedScopes(java.util.Collections.singletonList(new Scope("https://www.googleapis.com/auth/drive.file")))
                .setAccount(new Account(konto(), "com.google"))
                .build();
        Identity.getAuthorizationClient(this).authorize(zadanie)
                .addOnSuccessListener(w -> {
                    if (!w.hasResolution()) {
                        oddajToken(w);
                    } else if (interaktywnie) {
                        try {
                            startIntentSenderForResult(w.getPendingIntent().getIntentSender(), ZGODA, null, 0, 0, 0);
                        } catch (IntentSender.SendIntentException e) {
                            zdarzenie("bezTokenu", "tekst", "Nie można otworzyć logowania");
                        }
                    } else {
                        zdarzenie("bezTokenu", "tekst", "Dotknij „Synchronizuj”, żeby się zalogować");
                    }
                })
                .addOnFailureListener(e -> zdarzenie("bezTokenu", "tekst", opisBledu(e)));
    }

    private void oddajToken(AuthorizationResult w) {
        if (w.getAccessToken() != null) zdarzenie("token", "token", w.getAccessToken());
        else zdarzenie("bezTokenu", "tekst", "Google nie przyznał dostępu");
    }

    private String opisBledu(Exception e) {
        if (e instanceof ApiException && ((ApiException) e).getStatusCode() == 10) {
            return "Konfiguracja w Google Cloud nie jest jeszcze gotowa (błąd 10)";
        }
        return "Błąd logowania: " + e.getMessage();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        odbierz(intent);
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("App.wstecz()", wynik -> {
            if (!"true".equals(wynik)) finish();
        });
    }

    private File katalog() {
        return new File(getFilesDir(), "pliki");
    }

    private File plik(String nazwa) {
        if (nazwa == null || !NAZWA.matcher(nazwa).matches()) throw new IllegalArgumentException("Zła nazwa");
        return new File(katalog(), nazwa);
    }

    private WebResourceResponse zasob(Uri u) {
        try {
            if (!"appassets.local".equals(u.getHost())) return null;
            String sciezka = u.getPath().substring(1);
            InputStream dane = sciezka.startsWith("pliki/")
                    ? new FileInputStream(plik(sciezka.substring(6)))
                    : getAssets().open(sciezka);
            String typ = sciezka.endsWith(".html") ? "text/html" : sciezka.endsWith(".js") ? "text/javascript"
                    : sciezka.endsWith(".css") ? "text/css" : sciezka.endsWith(".png") ? "image/png" : "image/jpeg";
            return new WebResourceResponse(typ, "UTF-8", dane);
        } catch (IOException | IllegalArgumentException e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Brak", null, null);
        }
    }

    // ---- zdarzenia do strony ----

    private void zdarzenie(String typ, Object... pary) {
        JSONObject o = new JSONObject();
        try {
            o.put("typ", typ);
            for (int i = 0; i < pary.length; i += 2) o.put((String) pary[i], pary[i + 1]);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        runOnUiThread(() -> {
            if (gotowe) web.evaluateJavascript("App.zdarzenie(" + o + ")", null);
            else kolejka.add(o);
        });
    }

    private interface Zadanie {
        void wykonaj() throws Exception;
    }

    private void wTle(String opis, Zadanie z) {
        praca.execute(() -> {
            try {
                z.wykonaj();
            } catch (Exception | OutOfMemoryError e) {
                zdarzenie("blad", "tekst", opis + ": " + e.getMessage());
            }
        });
    }

    // ---- import zdjęć i PDF ----

    private void odbierz(Intent intent) {
        if (intent == null) return;
        String akcja = intent.getAction();
        if (!Intent.ACTION_SEND.equals(akcja) && !Intent.ACTION_SEND_MULTIPLE.equals(akcja)) return;
        List<Uri> adresy = new ArrayList<>();
        ClipData c = intent.getClipData();
        boolean samTekst = "text/plain".equals(intent.getType())
                && intent.getCharSequenceExtra(Intent.EXTRA_TEXT) != null
                && intent.getParcelableExtra(Intent.EXTRA_STREAM) == null;
        if (c != null && !samTekst) {
            for (int i = 0; i < c.getItemCount(); i++) {
                Uri u = c.getItemAt(i).getUri();
                if (u != null) adresy.add(u);
            }
        }
        if (adresy.isEmpty()) {
            Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (u != null) adresy.add(u);
        }
        if (!adresy.isEmpty()) {
            importuj(adresy);
        } else {
            CharSequence t = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (t != null) zdarzenie("udostepnionyTekst", "tekst", t.toString());
        }
        intent.setAction(Intent.ACTION_MAIN);
    }

    private void importuj(List<Uri> adresy) {
        zdarzenie("czekaj", "tekst", "Odczytuję tekst… to może chwilę potrwać");
        wTle("Nie udało się dodać pliku", () -> {
            // przyjmujemy tylko content://, żeby inna aplikacja nie wskazała naszych prywatnych plików
            for (Uri u : adresy) {
                if (!"content".equals(u.getScheme())) throw new IOException("nieobsługiwany adres");
            }
            JSONArray pliki = new JSONArray();
            StringBuilder tekst = new StringBuilder();
            TessBaseAPI ocr = silnik();
            try {
                for (Uri u : adresy) {
                    String typ = getContentResolver().getType(u);
                    if ("application/pdf".equals(typ)) {
                        zPdf(u, ocr, pliki, tekst);
                    } else if (typ != null && typ.startsWith("text/")) {
                        try (InputStream we = getContentResolver().openInputStream(u)) {
                            tekst.append(dekoduj(czytaj(we), null)).append('\n');
                        }
                    } else {
                        String nazwa = UUID.randomUUID() + ".jpg";
                        Bitmap b = obraz(u);
                        zapiszJpg(b, plik(nazwa));
                        tekst.append(odczytaj(ocr, b)).append('\n');
                        b.recycle();
                        pliki.put(nazwa);
                    }
                }
            } finally {
                ocr.recycle();
            }
            zdarzenie("dodano", "pliki", pliki, "tekst", tekst.toString().trim());
        });
    }

    private Bitmap obraz(Uri u) throws IOException {
        BitmapFactory.Options o = new BitmapFactory.Options();
        o.inJustDecodeBounds = true;
        try (InputStream we = getContentResolver().openInputStream(u)) {
            BitmapFactory.decodeStream(we, null, o);
        }
        if (o.outWidth <= 0) throw new IOException("to nie jest obraz");
        // zmniejszamy według krótszego boku, żeby długie zrzuty zostały czytelne
        o.inSampleSize = 1;
        while (Math.min(o.outWidth, o.outHeight) / o.inSampleSize > 2400
                || (long) o.outWidth * o.outHeight / ((long) o.inSampleSize * o.inSampleSize) > 24_000_000L) {
            o.inSampleSize *= 2;
        }
        o.inJustDecodeBounds = false;
        Bitmap b;
        try (InputStream we = getContentResolver().openInputStream(u)) {
            b = BitmapFactory.decodeStream(we, null, o);
        }
        if (b == null) throw new IOException("nie da się otworzyć obrazu");
        int obrot = 0;
        try (InputStream we = getContentResolver().openInputStream(u)) {
            obrot = new ExifInterface(we).getRotationDegrees();
        }
        if (obrot == 0) return b;
        Matrix m = new Matrix();
        m.postRotate(obrot);
        return Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
    }

    private void zapiszJpg(Bitmap b, File cel) throws IOException {
        try (OutputStream wy = new FileOutputStream(cel)) {
            b.compress(Bitmap.CompressFormat.JPEG, 90, wy);
        }
    }

    private TessBaseAPI silnik() throws IOException {
        // Tesseract czyta model z pliku, więc przy pierwszym użyciu kopiujemy go z aplikacji
        File dane = new File(getNoBackupFilesDir(), "tessdata");
        File model = new File(dane, "pol.traineddata");
        if (!model.exists()) {
            dane.mkdirs();
            File tymczasowy = new File(dane, "pol.tmp");
            try (InputStream we = getAssets().open("tessdata/pol.traineddata")) {
                Files.copy(we, tymczasowy.toPath(), StandardCopyOption.REPLACE_EXISTING);
            }
            Files.move(tymczasowy.toPath(), model.toPath(), StandardCopyOption.ATOMIC_MOVE);
        }
        TessBaseAPI ocr = new TessBaseAPI();
        if (!ocr.init(getNoBackupFilesDir().getAbsolutePath(), "pol")) throw new IOException("nie działa OCR");
        ocr.setPageSegMode(TessBaseAPI.PageSegMode.PSM_AUTO);   // domyślnie zakłada jeden blok tekstu
        return ocr;
    }

    private String odczytaj(TessBaseAPI ocr, Bitmap b) {
        // Tesseract najlepiej radzi sobie przy szerokości ok. 2000-2400 punktów
        float skala = b.getWidth() < 2000 ? Math.min(2f, 2000f / b.getWidth()) : Math.min(1f, 2400f / b.getWidth());
        int krok = (int) (3000 / skala);
        StringBuilder s = new StringBuilder();
        for (int y = 0; y < b.getHeight(); ) {
            int wys = Math.min(krok, b.getHeight() - y);
            if (y + wys < b.getHeight()) wys = miejsceCiecia(b, y + wys) - y;
            Bitmap kawalek = Bitmap.createBitmap(b, 0, y, b.getWidth(), wys);
            y += wys;
            int w = Math.round(kawalek.getWidth() * skala), h = Math.round(wys * skala);
            if (w < 32 || h < 32) continue;
            Bitmap duzy = Bitmap.createScaledBitmap(kawalek, w, h, true);
            int[] punkty = new int[w * h];
            duzy.getPixels(punkty, 0, w, 0, 0, w, h);
            byte[] szary = new byte[w * h];
            for (int i = 0; i < punkty.length; i++) {
                int c = punkty[i];
                szary[i] = (byte) ((Color.red(c) * 299 + Color.green(c) * 587 + Color.blue(c) * 114) / 1000);
            }
            Tlo.wyrownaj(szary, w, h);
            for (int i = 0; i < punkty.length; i++) punkty[i] = 0xFF000000 | (szary[i] & 255) * 0x010101;
            Bitmap gotowy = Bitmap.createBitmap(punkty, w, h, Bitmap.Config.ARGB_8888);
            ocr.setImage(gotowy);
            s.append(ocr.getUTF8Text()).append('\n');
            ocr.clear();
            gotowy.recycle();
        }
        return s.toString().trim();
    }

    /** Najbardziej jednolity wiersz tuż nad granicą kawałka, żeby nie przeciąć linii tekstu. */
    private int miejsceCiecia(Bitmap b, int granica) {
        int[] wiersz = new int[b.getWidth()];
        int najlepszy = granica, najmniej = Integer.MAX_VALUE;
        for (int y = granica; y > Math.max(1, granica - 300); y--) {
            b.getPixels(wiersz, 0, wiersz.length, 0, y - 1, wiersz.length, 1);
            int min = 255, max = 0;
            for (int c : wiersz) {
                min = Math.min(min, Color.green(c));
                max = Math.max(max, Color.green(c));
            }
            if (max - min < najmniej) {
                najmniej = max - min;
                najlepszy = y;
            }
        }
        return najlepszy;
    }

    private void zPdf(Uri u, TessBaseAPI ocr, JSONArray pliki, StringBuilder tekst) throws Exception {
        try (ParcelFileDescriptor f = getContentResolver().openFileDescriptor(u, "r");
             PdfRenderer pdf = new PdfRenderer(f)) {
            if (pdf.getPageCount() > 20) throw new IOException("PDF ma więcej niż 20 stron");
            for (int i = 0; i < pdf.getPageCount(); i++) {
                try (PdfRenderer.Page s = pdf.openPage(i)) {
                    int szer = 1600;
                    int wys = Math.max(1, Math.min(8000, szer * s.getHeight() / s.getWidth()));
                    Bitmap b = Bitmap.createBitmap(szer, wys, Bitmap.Config.ARGB_8888);
                    b.eraseColor(Color.WHITE);
                    s.render(b, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                    String nazwa = UUID.randomUUID() + ".jpg";
                    zapiszJpg(b, plik(nazwa));
                    pliki.put(nazwa);
                    tekst.append(odczytaj(ocr, b)).append('\n');
                    b.recycle();
                }
            }
        }
    }

    @Override
    protected void onActivityResult(int kod, int wynik, Intent dane) {
        super.onActivityResult(kod, wynik, dane);
        aktualizacje.czekaNaWynik(false);
        if (kod == ZGODA) {
            try {
                oddajToken(Identity.getAuthorizationClient(this).getAuthorizationResultFromIntent(dane));
            } catch (ApiException e) {
                zdarzenie("bezTokenu", "tekst", wynik == RESULT_OK ? opisBledu(e) : "Logowanie przerwane");
            }
            return;
        }
        if (kod == KONTO) {
            String nazwa = wynik == RESULT_OK && dane != null ? dane.getStringExtra(AccountManager.KEY_ACCOUNT_NAME) : null;
            if (nazwa != null) {
                getSharedPreferences("sync", MODE_PRIVATE).edit().putString("konto", nazwa).apply();
                zdarzenie("polaczono");
            }
            return;
        }
        if (wynik != RESULT_OK) {
            if (kod == APARAT && zdjecie != null) plik(zdjecie).delete();
            return;
        }
        if (kod == APARAT && zdjecie != null) {
            Uri u = udostepnialny(zdjecie);
            String surowe = zdjecie;
            importuj(java.util.Collections.singletonList(u));
            praca.execute(() -> plik(surowe).delete());
        } else if (kod == PLIKI && dane != null) {
            List<Uri> adresy = new ArrayList<>();
            if (dane.getClipData() != null) {
                for (int i = 0; i < dane.getClipData().getItemCount(); i++) {
                    adresy.add(dane.getClipData().getItemAt(i).getUri());
                }
            } else if (dane.getData() != null) {
                adresy.add(dane.getData());
            }
            if (!adresy.isEmpty()) importuj(adresy);
        } else if (kod == EKSPORT && dane != null) {
            eksportuj(dane.getData());
        } else if (kod == IMPORT && dane != null) {
            wczytajKopie(dane.getData());
        }
    }

    private Uri udostepnialny(String nazwa) {
        return FileProvider.getUriForFile(this, getPackageName() + ".pliki", plik(nazwa));
    }

    // ---- kopia zapasowa ----

    private File baza() {
        return new File(getFilesDir(), "przepisy.json");
    }

    private void eksportuj(Uri cel) {
        zdarzenie("czekaj", "tekst", "Zapisuję kopię…");
        wTle("Nie udało się zapisać kopii", () -> {
            try (ZipOutputStream zip = new ZipOutputStream(getContentResolver().openOutputStream(cel, "wt"))) {
                zip.putNextEntry(new ZipEntry("przepisy.json"));
                Files.copy(baza().toPath(), zip);
                File[] pliki = katalog().listFiles();
                if (pliki != null) {
                    for (File f : pliki) {
                        if (f.getName().endsWith(".tmp")) continue;
                        zip.putNextEntry(new ZipEntry("pliki/" + f.getName()));
                        Files.copy(f.toPath(), zip);
                    }
                }
            }
            zdarzenie("info", "tekst", "Kopia zapisana.");
        });
    }

    private void wczytajKopie(Uri zrodlo) {
        zdarzenie("czekaj", "tekst", "Wczytuję kopię…");
        wTle("Nie udało się wczytać kopii", () -> {
            String json = null;
            try (ZipInputStream zip = new ZipInputStream(getContentResolver().openInputStream(zrodlo))) {
                for (ZipEntry e; (e = zip.getNextEntry()) != null; ) {
                    String n = e.getName();
                    if (n.equals("przepisy.json")) {
                        json = new String(czytajBezLimitu(zip), StandardCharsets.UTF_8);
                    } else if (n.startsWith("pliki/") && NAZWA.matcher(n.substring(6)).matches()) {
                        File cel = plik(n.substring(6));
                        if (!cel.exists()) Files.copy(zip, cel.toPath());
                    }
                }
            }
            if (json == null) throw new IOException("to nie jest kopia przepisów");
            zdarzenie("kopia", "tekst", json);
        });
    }

    // ---- pomocnicze ----

    private static byte[] czytajBezLimitu(InputStream we) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] bufor = new byte[65536];
        for (int n; (n = we.read(bufor)) > 0; ) b.write(bufor, 0, n);
        return b.toByteArray();
    }

    private static byte[] czytaj(InputStream we) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        byte[] bufor = new byte[65536];
        for (int n; (n = we.read(bufor)) > 0; ) {
            b.write(bufor, 0, n);
            if (b.size() > 5 * 1024 * 1024) throw new IOException("za duży plik lub strona");
        }
        return b.toByteArray();
    }

    private static String dekoduj(byte[] dane, String naglowek) {
        Pattern p = Pattern.compile("charset=[\"']?([A-Za-z0-9_-]+)");
        Matcher m = p.matcher(naglowek == null ? "" : naglowek);
        if (!m.find()) {
            m = p.matcher(new String(dane, 0, Math.min(dane.length, 5000), StandardCharsets.ISO_8859_1));
            if (!m.find()) return new String(dane, StandardCharsets.UTF_8);
        }
        try {
            return new String(dane, Charset.forName(m.group(1)));
        } catch (IllegalArgumentException e) {
            return new String(dane, StandardCharsets.UTF_8);
        }
    }

    /** Funkcje widoczne dla strony jako window.Android. */
    private class Most {
        @JavascriptInterface
        public void gotowe() {
            runOnUiThread(() -> {
                gotowe = true;
                for (JSONObject o : kolejka) web.evaluateJavascript("App.zdarzenie(" + o + ")", null);
                kolejka.clear();
            });
        }

        @JavascriptInterface
        public String wczytaj() throws IOException {
            File f = baza();
            return f.exists() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : "";
        }

        @JavascriptInterface
        public boolean zapisz(String json) {
            File tymczasowy = new File(getFilesDir(), "przepisy.json.tmp");
            try {
                try (FileOutputStream wy = new FileOutputStream(tymczasowy)) {
                    wy.write(json.getBytes(StandardCharsets.UTF_8));
                    wy.getFD().sync();
                }
                Files.move(tymczasowy.toPath(), baza().toPath(), StandardCopyOption.ATOMIC_MOVE);
                return true;
            } catch (IOException e) {
                return false;
            }
        }

        @JavascriptInterface
        public void aparat() {
            runOnUiThread(() -> {
                zdjecie = UUID.randomUUID() + ".tmp";
                Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                Uri u = udostepnialny(zdjecie);
                i.putExtra(MediaStore.EXTRA_OUTPUT, u);
                i.setClipData(ClipData.newRawUri("", u));
                i.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                try {
                    startActivityForResult(i, APARAT);
                } catch (android.content.ActivityNotFoundException e) {
                    zdarzenie("blad", "tekst", "Brak aplikacji aparatu");
                }
            });
        }

        @JavascriptInterface
        public void wybierzPliki() {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/*", "application/pdf", "text/plain"});
            i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            runOnUiThread(() -> startActivityForResult(i, PLIKI));
        }

        @JavascriptInterface
        public void pobierz(String adres) {
            wTle("Nie udało się pobrać strony", () -> {
                URL url = new URL(adres);
                if (!url.getProtocol().equals("https")) url = new URL("https", url.getHost(), url.getFile());
                HttpURLConnection c = (HttpURLConnection) url.openConnection();
                c.setConnectTimeout(20000);
                c.setReadTimeout(20000);
                c.setRequestProperty("User-Agent", "Mozilla/5.0 (Android) Przepisy");
                c.setRequestProperty("Accept-Language", "pl");
                if ("www.youtube.com".equals(url.getHost())) {
                    // bez tego YouTube w Europie zwraca stronę z pytaniem o ciasteczka; SOCS=CAI = „odrzuć”
                    c.setRequestProperty("Cookie", "SOCS=CAI");
                    c.setRequestProperty("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36");
                }
                try (InputStream we = c.getInputStream()) {
                    zdarzenie("strona", "adres", adres, "html", dekoduj(czytaj(we), c.getContentType()));
                } finally {
                    c.disconnect();
                }
            });
        }

        @JavascriptInterface
        public void usunPliki(String json) throws JSONException {
            JSONArray a = new JSONArray(json);
            for (int i = 0; i < a.length(); i++) plik(a.getString(i)).delete();
        }

        @JavascriptInterface
        public void udostepnij(String tytul, String tekst, String jsonPlikow) throws JSONException {
            JSONArray a = new JSONArray(jsonPlikow);
            ArrayList<Uri> adresy = new ArrayList<>();
            for (int i = 0; i < a.length(); i++) adresy.add(udostepnialny(a.getString(i)));
            Intent i = new Intent(adresy.size() > 1 ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND);
            i.putExtra(Intent.EXTRA_SUBJECT, tytul);
            if (adresy.isEmpty()) {
                i.setType("text/plain").putExtra(Intent.EXTRA_TEXT, tekst);
            } else {
                i.putExtra(Intent.EXTRA_TEXT, tekst);
                i.setType("image/jpeg").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                ClipData c = ClipData.newRawUri("", adresy.get(0));
                for (int k = 1; k < adresy.size(); k++) c.addItem(new ClipData.Item(adresy.get(k)));
                i.setClipData(c);
                if (adresy.size() > 1) i.putParcelableArrayListExtra(Intent.EXTRA_STREAM, adresy);
                else i.putExtra(Intent.EXTRA_STREAM, adresy.get(0));
            }
            runOnUiThread(() -> startActivity(Intent.createChooser(i, "Wyślij przepis")));
        }

        @JavascriptInterface
        public String konto() {
            return MainActivity.this.konto();
        }

        @JavascriptInterface
        public void polaczKonto() {
            Intent i = AccountManager.newChooseAccountIntent(null, null, new String[]{"com.google"}, null, null, null, null);
            runOnUiThread(() -> startActivityForResult(i, KONTO));
        }

        @JavascriptInterface
        public void odlaczKonto() {
            getSharedPreferences("sync", MODE_PRIVATE).edit().remove("konto").apply();
        }

        @JavascriptInterface
        public void token(boolean interaktywnie) {
            runOnUiThread(() -> popros(interaktywnie));
        }

        @JavascriptInterface
        public boolean zapiszPlik(String nazwa, String base64) {
            try {
                File tymczasowy = new File(katalog(), "pobieranie.tmp");
                Files.write(tymczasowy.toPath(), Base64.decode(base64, Base64.DEFAULT));
                Files.move(tymczasowy.toPath(), plik(nazwa).toPath(), StandardCopyOption.ATOMIC_MOVE);
                return true;
            } catch (IOException | IllegalArgumentException e) {
                return false;
            }
        }

        @JavascriptInterface
        public void niegas(boolean w) {
            runOnUiThread(() -> {
                if (w) getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface
        public void wolne(boolean w) {
            aktualizacje.wolne(w);
        }

        @JavascriptInterface
        public void aktualizuj() {
            runOnUiThread(() -> aktualizacje.instaluj());
        }

        @JavascriptInterface
        public String wersja() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (android.content.pm.PackageManager.NameNotFoundException e) {
                return "?";
            }
        }

        @JavascriptInterface
        public void zglosBlad() {
            String tresc = "Co się stało?\n\n\nCo robiłeś(-aś) przed błędem?\n\n\n---\nAplikacja: " + wersja()
                    + "\nTelefon: " + android.os.Build.MANUFACTURER + " " + android.os.Build.MODEL
                    + "\nAndroid: " + android.os.Build.VERSION.RELEASE;
            Intent i = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:witek384@gmail.com?subject="
                    + Uri.encode("Moje przepisy – zgłoszenie błędu") + "&body=" + Uri.encode(tresc)));
            runOnUiThread(() -> {
                try {
                    startActivity(i);
                } catch (android.content.ActivityNotFoundException e) {
                    zdarzenie("info", "tekst", "Brak aplikacji pocztowej. Napisz na witek384@gmail.com");
                }
            });
        }

        @JavascriptInterface
        public void eksport() {
            Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("application/zip").putExtra(Intent.EXTRA_TITLE, "przepisy-kopia.zip");
            runOnUiThread(() -> startActivityForResult(i, EKSPORT));
        }

        @JavascriptInterface
        public void importKopii() {
            Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            runOnUiThread(() -> startActivityForResult(i, IMPORT));
        }
    }
}
