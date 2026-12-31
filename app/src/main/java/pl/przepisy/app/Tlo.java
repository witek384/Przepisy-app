package pl.przepisy.app;

/** Przygotowanie zdjęcia do OCR na samych liczbach (bez Androida, więc da się testować). */
final class Tlo {
    private static final int BLOK = 8, PROMIEN = 12;

    /** Wyrównuje oświetlenie: każdy punkt dzielony przez jasność tła w okolicy. Zmienia tablicę szarości 0..255. */
    static void wyrownaj(byte[] szary, int w, int h) {
        long suma = 0;
        for (byte b : szary) suma += b & 255;
        if (suma / Math.max(1, szary.length) < 110) {   // ciemny motyw: odwracamy na czarne na białym
            for (int i = 0; i < szary.length; i++) szary[i] = (byte) (255 - (szary[i] & 255));
        }
        int mw = (w + BLOK - 1) / BLOK, mh = (h + BLOK - 1) / BLOK;
        // średnia w blokach, potem rozmycie przez tablicę sum
        long[] sumy = new long[(mw + 1) * (mh + 1)];
        for (int y = 0; y < mh; y++) {
            long wiersz = 0;
            for (int x = 0; x < mw; x++) {
                int s = 0, n = 0;
                for (int j = y * BLOK; j < Math.min(h, (y + 1) * BLOK); j++) {
                    for (int i = x * BLOK; i < Math.min(w, (x + 1) * BLOK); i++, n++) s += szary[j * w + i] & 255;
                }
                wiersz += s / n;
                sumy[(y + 1) * (mw + 1) + x + 1] = sumy[y * (mw + 1) + x + 1] + wiersz;
            }
        }
        float[] tlo = new float[mw * mh];
        for (int y = 0; y < mh; y++) {
            int g = Math.max(0, y - PROMIEN), d = Math.min(mh, y + PROMIEN + 1);
            for (int x = 0; x < mw; x++) {
                int l = Math.max(0, x - PROMIEN), p = Math.min(mw, x + PROMIEN + 1);
                long s = sumy[d * (mw + 1) + p] - sumy[g * (mw + 1) + p] - sumy[d * (mw + 1) + l] + sumy[g * (mw + 1) + l];
                tlo[y * mw + x] = (float) s / ((d - g) * (p - l));
            }
        }
        for (int y = 0; y < h; y++) {
            float fy = Math.max(0, Math.min(mh - 1, (y + 0.5f) / BLOK - 0.5f));
            int y0 = (int) fy, y1 = Math.min(mh - 1, y0 + 1);
            for (int x = 0; x < w; x++) {
                float fx = Math.max(0, Math.min(mw - 1, (x + 0.5f) / BLOK - 0.5f));
                int x0 = (int) fx, x1 = Math.min(mw - 1, x0 + 1);
                float gora = tlo[y0 * mw + x0] + (tlo[y0 * mw + x1] - tlo[y0 * mw + x0]) * (fx - x0);
                float dol = tlo[y1 * mw + x0] + (tlo[y1 * mw + x1] - tlo[y1 * mw + x0]) * (fx - x0);
                float t = Math.max(1, gora + (dol - gora) * (fy - y0));
                float v = (szary[y * w + x] & 255) / t;        // 1.0 = tło
                v = (v - 0.30f) / 0.67f;                       // mocniejszy kontrast
                szary[y * w + x] = (byte) (Math.max(0, Math.min(1, v)) * 255);
            }
        }
    }

    private Tlo() {}
}
