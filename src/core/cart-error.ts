/** Separate from the false-zero reload marker. */
export const ERROR_RELOAD_KEY = "psn-free-checkout-error-reload";
export const ERROR_RELOAD_COOLDOWN_MS = 15_000;

export const CART_ERROR_PHRASES: readonly string[] = [
  // de
  "etwas ist schiefgelaufen", "etwas ist schief gelaufen", "etwas ging schief",
  "ein fehler ist aufgetreten", "ein fehler aufgetreten", "ein unerwarteter fehler aufgetreten", "ein unerwarteter fehler ist aufgetreten",
  "fehler ist aufgetreten", "es gab ein problem",
  // en
  "something went wrong", "something has gone wrong", "an error occurred",
  "an error has occurred", "an unexpected error occurred", "an unexpected error has occurred",
  "an error was encountered", "there was an error", "there was a problem",
  "we encountered an error", "we're having trouble", "couldn't load your cart",
  // fr
  "un problème est survenu", "une erreur s'est produite", "une erreur est survenue",
  "un problème s'est produit", "quelque chose s'est mal passé", "une erreur inattendue s'est produite",
  // es
  "algo salió mal", "algo ha salido mal", "se ha producido un error", "se produjo un error",
  "ha ocurrido un error", "ocurrió un error", "se ha producido un problema", "ocurrió un problema",
  // it
  "si è verificato un errore", "qualcosa è andato storto", "qualcosa è andata storta",
  "si è verificato un problema", "è avvenuto un errore",
  // pt
  "algo deu errado", "ocorreu um erro", "algo correu mal", "ocorreu um problema",
  "aconteceu um erro", "algo não correu bem",
  // nl
  "er is iets misgegaan", "er ging iets mis", "er is een fout opgetreden", "er is een probleem opgetreden",
  // pl
  "coś poszło nie tak", "wystąpił błąd", "wystąpił problem", "wystąpił nieoczekiwany błąd",
  // ru / uk
  "что-то пошло не так", "произошла ошибка", "возникла ошибка",
  "произошла непредвиденная ошибка", "возникла проблема",
  "щось пішло не так", "сталася помилка", "виникла помилка",
  // ja
  "問題が発生しました", "エラーが発生しました", "問題が生じました", "エラーが起こりました",
  // zh
  "出了点问题", "出了點問題", "出了问题", "出了問題", "出错了", "出錯了",
  "发生错误", "發生錯誤", "发生了错误", "發生了錯誤", "出现错误", "出現錯誤",
  "出现问题", "出現問題", "出现了问题", "出現了問題", "出现了错误", "出現了錯誤",
  "发生了一个错误", "發生了一個錯誤", "发生问题", "發生問題",
  // ko
  "문제가 발생했습니다", "오류가 발생했습니다", "문제가 발생하였습니다",
  "오류가 발생하였습니다", "문제가 발생", "오류가 발생",
  // tr
  "bir şeyler ters gitti", "bir hata oluştu", "bir sorun oluştu", "bir hata meydana geldi",
  // cs / sk / hu
  "něco se pokazilo", "došlo k chybě", "vyskytla se chyba",
  "niečo sa pokazilo", "vyskytla sa chyba", "došlo k chybe",
  "valami hiba történt", "valami elromlott", "hiba történt", "probléma merült fel",
  // nordic
  "något gick fel", "något har gått fel", "ett fel uppstod", "ett fel har uppstått",
  "noget gik galt", "der opstod en fejl", "der er opstået en fejl",
  "noe gikk galt", "det oppstod en feil", "en feil oppstod",
  "jokin meni pieleen", "tapahtui virhe", "virhe tapahtui",
  // el / ar / he / th / vi
  "κάτι πήγε στραβά", "παρουσιάστηκε σφάλμα", "προέκυψε σφάλμα",
  "παρουσιάστηκε κάποιο σφάλμα", "παρουσιάστηκε πρόβλημα",
  "حدث خطأ", "حدثت مشكلة", "حدث مشكلة", "حدث خطأ ما", "واجهنا مشكلة", "حدثت مشكلة ما",
  "משהו השתבש", "אירעה שגיאה", "התרחשה שגיאה",
  "เกิดข้อผิดพลาด", "มีบางอย่างผิดพลาด", "เกิดปัญหา",
  "đã xảy ra lỗi", "có lỗi xảy ra", "đã có lỗi xảy ra",
  // other
  "ceva nu a funcționat", "a apărut o eroare", "s-a produs o eroare", "ceva a mers greșit",
  "terjadi kesalahan", "ada yang salah", "terjadi masalah",
  "нещо се обърка", "възникна грешка",
  "nešto je pošlo po zlu", "došlo je do pogreške",
];

export function normalizeErrorText(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/[’‘ʼ]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

const NORMALIZED = CART_ERROR_PHRASES.map(normalizeErrorText);

/** Returns the matching error phrase, or null. */
export function matchCartErrorText(text: string): string | null {
  if (!text) return null;
  const normalized = normalizeErrorText(text);
  return NORMALIZED.find((phrase) => normalized.includes(phrase)) ?? null;
}

/** Error identifiers such as error-message, cartError, checkout_error. */
export function isCartErrorIdentifier(id: string | null | undefined): boolean {
  if (!id) return false;
  const split = id.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
  // "Terror" is not an error; coupon and wallet validation messages are not cart load failures.
  if (!split.replace(/terror/g, "").includes("error")) return false;
  if (/(coupon|voucher|promo|redeem|wallet|no-error|noerror|without-error)/.test(split)) return false;
  return true;
}

export function isCheckoutErrorPath(pathname: string): boolean {
  return /(?:^|\/)(?:error|errors|error-page)(?:\/|$|\.html?$)/i.test(pathname);
}

export interface CartErrorSignal {
  id: string;
  at: number;
  action: "cart error -> reload";
  text: string;
  sessionId: string;
  frameStartedAt?: number;
}

export function parseCartErrorSignal(value: unknown): CartErrorSignal | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Partial<CartErrorSignal>;
  if (
    v.action !== "cart error -> reload" ||
    typeof v.id !== "string" ||
    typeof v.at !== "number" ||
    !Number.isFinite(v.at) ||
    typeof v.text !== "string"
  ) return null;
  return {
    id: v.id,
    at: v.at,
    action: v.action,
    text: v.text,
    sessionId: typeof v.sessionId === "string" ? v.sessionId : "",
    ...(typeof v.frameStartedAt === "number" ? { frameStartedAt: v.frameStartedAt } : {}),
  };
}

/** Milliseconds until another error reload is allowed. */
export function errorReloadWaitMs(last: number | null, now: number): number {
  if (last == null || !Number.isFinite(last) || last <= 0) return 0;
  const age = now - last;
  if (age >= ERROR_RELOAD_COOLDOWN_MS) return 0;
  // Clock moved backwards: wait at most one full cooldown.
  return Math.min(ERROR_RELOAD_COOLDOWN_MS, ERROR_RELOAD_COOLDOWN_MS - age);
}

export function isStoreCartPath(pathname: string): boolean {
  return /^(?:\/[a-z]{2}-[a-z]{2})?\/(?:pages\/)?cart\/?$/i.test(pathname);
}
