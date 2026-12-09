/**
 * Names shared by the foreground page and the `systemProvider` entry.
 *
 * Kept in its own module (no imports) because both contexts need the strings and
 * neither should pull in the other: importing the Provider into page code made
 * the bundler hoist it into a shared chunk and the Provider entry collapsed into
 * a stub, which is why the card never received a queue.
 */
export const APP_ID = '8001749691786668';
export const SYSTEM_PLAYER_APP_ID = '8001650599023931';
export const PROVIDER_LIST_NAME = '网易云音乐';
export const PROVIDER_PATH = 'falcon://8001749691786668/systemProvider';
