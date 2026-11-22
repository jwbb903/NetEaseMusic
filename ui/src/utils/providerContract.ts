/**
 * Shared constants for the `mediaplayer_list` provider handshake.
 *
 * Lives in its own module on purpose: the provider bundle must stay
 * self-contained (the framework loads `providers/*.js` on its own, outside the
 * page graph). Letting `systemPlayer` import these from the provider module
 * created a cycle — provider → musicPlayer → systemPlayer → provider — and
 * rollup hoisted the provider's whole body into the shared `musicPlayer` chunk,
 * leaving a 220-byte stub behind. Both sides now import from here instead.
 */

/** List id. Must match `provider_info.name` in the `playAlbum` request. */
export const PROVIDER_LIST_NAME = 'nemusic_media_list';

/** Where the player should `$falcon.startProvider()` us. */
export const PROVIDER_PATH = 'falcon://8001749691786668/mediaPlayerListProvider';

/** The pen's built-in player app. */
export const SYSTEM_PLAYER_APP_ID = '8001650599023931';

/** Our own appid, quoted in `album_info.appId`. */
export const APP_ID = '8001749691786668';
