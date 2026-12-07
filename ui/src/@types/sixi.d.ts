declare module 'sixi' {
    export interface HttpRequestOptions {
        method?: string;
        url: string;
        body?: string;
        headers?: string[] | Record<string, string>;
        timeout?: number;
        connectTimeout?: number;
        followLocation?: boolean;
        /** Add response headers to the result (`HttpResponse.headers`).
         *  Required for the eapi login flow: MUSIC_U arrives only as `Set-Cookie`. */
        includeResponseHeaders?: boolean;
    }

    export interface HttpResponse {
        status: number;
        body: string;
        headers?: Record<string, string>;
    }

    export interface HttpDownloadOptions extends HttpRequestOptions {
        filePath: string;
        /** [2.1.36] Cancellation token — pass the same string to
         *  `Shell.cancelDownload({ downloadId })` to abort the transfer. */
        downloadId?: string;
    }

    export interface HttpDownloadResponse {
        status: number;
        filePath: string;
        /** [2.1.36] True when the transfer was stopped by `cancelDownload`;
         *  `status` is 0 and the partial file has already been removed. */
        cancelled?: boolean;
    }

    export interface CancelDownloadOptions {
        downloadId: string;
    }

    export interface HttpStreamOptions extends HttpRequestOptions {
        requestId: string;
    }

    export interface HttpStreamDataEvent {
        requestId: string;
        line: string;
    }

    export interface HttpStreamEndEvent {
        requestId: string;
        status: number;
    }

    export interface HttpStreamErrorEvent {
        requestId: string;
        error: string;
    }

    export interface FileWriteOptions {
        path: string;
        content: string;
    }

    export interface FileWriteResponse {
        path: string;
        bytes: number;
    }

    export interface MusicLibraryFile {
        name: string;
        path: string;
        size: number;
    }

    export interface ParsedLyricLine {
        time: number;
        text: string;
        translation?: string;
    }

    export interface DeviceStorageInfo {
        total: string;
        used: string;
        free: string;
    }

    export interface DeviceInfoSnapshot {
        ip: string;
        mac: string;
        deviceName: string;
        systemVersion: string;
        networkType: string;
        deviceId: string;
        batteryPercent: string;
        storage: DeviceStorageInfo;
    }

    export interface DirectoryEntry {
        type: 'file' | 'directory';
        size: number;
        name: string;
        path: string;
    }

    export interface LocalHttpServerInfo {
        running: boolean;
        port: number;
        host: string;
        rootPath: string;
        baseUrl: string;
    }

    export class Shell {
        static initialize(): void;
        static exec(command: string): Promise<string>;
        static httpGet(url: string): Promise<string>;
        static httpRequest(options: HttpRequestOptions): Promise<HttpResponse>;
        static httpDownload(options: HttpDownloadOptions): Promise<HttpDownloadResponse>;
        static cancelDownload(options: CancelDownloadOptions): Promise<{ downloadId: string; ok: boolean }>;
        static httpStream(options: HttpStreamOptions): Promise<HttpStreamEndEvent>;
        static readFile(path: string): Promise<string>;
        static writeFile(options: FileWriteOptions): Promise<FileWriteResponse>;
        static fileExists(path: string): Promise<boolean>;
        static removeFile(path: string): Promise<boolean>;
        static makeDirs(path: string): Promise<boolean>;
        static getMusicLibrary(path: string): Promise<MusicLibraryFile[]>;
        static parseLyrics(content: string): Promise<ParsedLyricLine[]>;
        static getDeviceInfo(): Promise<DeviceInfoSnapshot>;
        static getDeviceId(): Promise<{ sn: string; mac: string }>;
        static readConversationIndex(path: string): Promise<any[]>;
        static listDirectory(path: string): Promise<DirectoryEntry[]>;
        static startLocalHttpServer(options: { rootPath: string; host?: string; port?: number }): Promise<LocalHttpServerInfo>;
        static stopLocalHttpServer(): Promise<LocalHttpServerInfo>;
        static getLocalHttpServerInfo(): Promise<LocalHttpServerInfo>;
        static getLocalFileUrl(path: string): Promise<string>;
        static getAbsoluteFileUrl(path: string): Promise<string>;
        static on(event: 'httpStreamData', callback: (event: HttpStreamDataEvent) => void): number;
        static on(event: 'httpStreamEnd', callback: (event: HttpStreamEndEvent) => void): number;
        static on(event: 'httpStreamError', callback: (event: HttpStreamErrorEvent) => void): number;
        static off(event?: string, callbackOrToken?: ((event: any) => void) | number): void;
    }

    export class AudioBridge {
        static playAudio(path: string): boolean;
        static pauseAudio(): void;
        static resumeAudio(): void;
        static stopAudio(): void;
        static seekAudio(positionMs: number): boolean;
        static getPosition(): number;
        static getDuration(): number;
        static isPlaying(): boolean;
        static checkAudioEOS(): boolean;
        static setAudioDevice(device: string): boolean;
        static getAudioDevice(): string;
        static listAudioDevices(): { name: string; description: string; isBluetooth: boolean; mac?: string }[];
        static releaseAudioDevice(): string;
        static acquireAudioDevice(): string;
        static getAudioDeviceState(): string;
        /** [FIX 2.0.2] BES2600 HCI-transport rescue; returns
         * "up" / "up-after-rescue" / "attach-failed" / "down". */
        static ensureBluetoothTransport(): string;
        static getLastError(): string;
        /** [PENMUSIC-PORT 1.0.95] Headset media keys + pub/sub bus (native). */
        static startMediaKeys(): boolean;
        static stopMediaKeys(): boolean;
        static getMediaKeyState(): MediaKeyNativeState;
        static on(event: string, callback: (payload: any) => void): number;
        static off(event?: string, callbackOrToken?: ((event: any) => void) | number): void;
    }

    export interface MediaKeyNativeState {
        running: boolean;
        devices: number;
        denied?: number;
        events?: number;
        names?: string[];
        error?: string;
        lastCommand?: string;
        lastDevice?: string;
    }

    export class ScanInput {
        static initialize(): Promise<void>;
        static deinitialize(): Promise<void>;
        static on(event: 'scan_input', callback: (data: string) => void): void;
    }

    const sixi: {
        Shell: typeof Shell;
        AudioBridge: typeof AudioBridge;
        ScanInput: typeof ScanInput;
    };

    export default sixi;
}
