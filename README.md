# Przepisy

Aplikacja na Androida (8.0+) do zbierania przepisów: zdjęcia, PDF, linki i tekst. Odczyt tekstu i baza działają w telefonie.

- Kod: `app/src/main/assets` (ekrany i logika), `MainActivity.java` (aparat, OCR, pliki).
- APK buduje GitHub Actions. Testy: `node --test test/*.test.js`.
- Stały podpis: sekrety `KEYSTORE_BASE64` i `KEYSTORE_PASSWORD`.
