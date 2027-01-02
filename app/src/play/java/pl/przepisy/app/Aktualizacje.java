package pl.przepisy.app;

import android.app.Activity;

import java.util.function.Consumer;

/** Wersja ze sklepu Google Play: aktualizuje ją sklep, więc aplikacja nic nie robi. */
class Aktualizacje {
    Aktualizacje(Activity a, Consumer<String> powiadom) { }
    void wolne(boolean w) { }
    void czekaNaWynik(boolean c) { }
    void pokazana() { }
    void schowana() { }
    void instaluj() { }
}
