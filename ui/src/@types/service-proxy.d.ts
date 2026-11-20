/**
 * `$service_proxy` — Falcon's service channel, implemented in `libfalcon.so`
 * (`falcon::service_proxy_module_init`). Only the members the app uses are
 * declared; the real object has more.
 *
 * Note the `$` prefix: like `$falcon`, this is a runtime-provided module, not an
 * npm package. `aiot-cli` leaves such specifiers external, which is why the
 * system player can `import ServiceProxy from '$service_proxy'` in its own
 * bundle.
 */
declare module '$service_proxy' {
    export default class ServiceProxy {
        onConnected: (() => void) | null;

        onDisconnected: (() => void) | null;

        /** Connect to `falcon://<providerAppId>/<serviceName>`. */
        connect(url: string): void;

        disconnect(): void;

        isConnected(): boolean;

        sendCommand(command: string, params?: any): any;
    }
}
