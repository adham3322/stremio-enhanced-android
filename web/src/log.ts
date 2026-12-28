// The app's own lines in the log. StremioPage.kt knows them by the prefix
const at = (write: (...a: unknown[]) => void) => (text: string) => write(`[Android] ${text}`);
export const log = { info: at(console.info), warn: at(console.warn), error: at(console.error) };
