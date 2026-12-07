// Update-Prüfung: vergleicht die eigene Version mit version.json auf dem Server.
// Bei einer neuen Version erscheint ein Hinweis mit Knopf zum Neuladen.
// Geprüft wird beim Start, beim Zurückkehren in die App und alle 30 Minuten.

const EIGENE = __APP_VERSION__;

async function serverVersion(): Promise<string | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return null;
    const v = (await res.json())?.version;
    return typeof v === "string" ? v : null;
  } catch {
    return null;
  }
}

async function neuLaden() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.update();
  } catch {
    /* ohne Service Worker einfach neu laden */
  }
  location.reload();
}

export function initUpdates() {
  const banner = document.getElementById("update-banner")!;
  const knopf = document.getElementById("update-check") as HTMLButtonElement;
  const meldung = document.getElementById("update-msg")!;
  let weggeklickt: string | null = null;

  const zeigen = (v: string) => {
    if (v === weggeklickt) return;
    banner.hidden = false;
  };

  /** true = neue Version gefunden, false = aktuell, null = nicht prüfbar */
  async function pruefen(): Promise<boolean | null> {
    if (!import.meta.env.PROD) return null;
    const v = await serverVersion();
    if (v == null) return null;
    if (v !== EIGENE) {
      zeigen(v);
      return true;
    }
    return false;
  }

  document.getElementById("update-reload")!.addEventListener("click", neuLaden);
  document.getElementById("update-later")!.addEventListener("click", async () => {
    banner.hidden = true;
    weggeklickt = await serverVersion(); // erst bei einer noch neueren Version wieder melden
  });

  knopf.addEventListener("click", async () => {
    knopf.disabled = true;
    meldung.textContent = "Prüfe …";
    const r = await pruefen();
    if (r === true) {
      weggeklickt = null;
      banner.hidden = false;
      meldung.textContent = "Neue Version verfügbar.";
    } else if (r === false) meldung.textContent = "Die App ist aktuell.";
    else meldung.textContent = import.meta.env.PROD ? "Prüfung nicht möglich, keine Verbindung." : "Nur in der veröffentlichten Fassung.";
    knopf.disabled = false;
  });

  void pruefen();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void pruefen();
  });
  setInterval(() => document.visibilityState === "visible" && void pruefen(), 30 * 60 * 1000);
}
