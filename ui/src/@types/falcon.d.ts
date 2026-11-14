type HttpRequestMethod = 'GET' | 'POST' | 'DELETE' | 'PATCH' | 'PUT';
type HttpResponse = {
    statusCode: number,
    headers: { [key: string]: string },
    data: any,
    statusText?: string,
    error?: string
}

type Falcon = {
    on<T>(eventName: string, callback: FalconCallback<T>): void,
    off<T>(eventName: string, callback?: FalconCallback<T>): void,
    trigger<T>(eventName: string, data: T): void,
    navTo<T, C = any>(target: string, options: T, config?: C): void,
    back(): void,
    jsapi: {
        storage: {
            setStorage(params: { key: string; data: string }): Promise<any>;
            getStorage(params: { key: string }): Promise<{ data: string }>;
            getStorageInfo(params: {}): Promise<{ keys: string[]; currentSize: number; limitSize: number; }>;
        },
        http: {
            request(params: {
                url: string,
                method?: HttpRequestMethod,
                headers?: { [key: string]: string },
                data?: any,
                timeout?: number,
            }): Promise<HttpResponse>;
        }
    },
    closeApp: () => void,
    closePageByName: (pageName: string) => void,
    closePageById: (pageId: string) => void,
    $app: {
        finish: () => void,
    },
    useDefaultBasePageClass: (basePage: any) => void,
    soundPlayer?: SoundPlayer,
    globalModule?: GlobalModule,
    store?: Store,
    appLaunchCompleted?: boolean,
    ServiceProvider?: typeof ServiceProvider,
    env?: {
        screenWidth?: number,
        screenHeight?: number,
        [key: string]: any
    }
};

type FalconEvent<T> = {
    type: string,
    timestamp: string,
    data: T
};

type FalconCallback<T> = (data: FalconEvent<T>) => void;

declare const $falcon: Falcon;

interface SoundPlayer {
    play(url: string): Promise<void>;
    pause(): void;
    resume(): void;
    stop(): void;
    seek(position: number): void;
    getPosition(): number;
    getDuration(): number;
    setVolume(volume: number): void;
    on(event: string, callback: (data: any) => void): void;
    off(event: string, callback?: (data: any) => void): void;
}

interface GlobalModule {
    get(key: string): any;
    set(key: string, value: any): void;
    delete(key: string): void;
    clear(): void;
}

interface Store {
    state: {
        playerInfo: {
            action: boolean;
            trackId: string;
            albumId: string;
            imgSrc: string;
            [key: string]: any;
        };
        [key: string]: any;
    };
    commit(mutationName: string, params?: { key?: string; value?: any }): void;
    dispatch(actionName: string, params?: any): Promise<any>;
}

declare class ServiceProvider {
    onCreate(options?: any): void;
    onDestroy(): void;
    onNewOptions(options?: any): void;
    onConnected(p?: any): void;
    onCommand(action: string, params: any, cb: Function): void;
    connect(path: string): void;
    sendCommand(command: string, params?: any): void;
    sendProviderReady(options?: any): void;
    getPoviderName(): string;
}

declare module 'global' {
    export class Global {
        get(key: string): any;
        set(key: string, value: any): void;
        delete(key: string): void;
        clear(): void;
    }
}

declare module 'soundPlayer' {
    export class SoundPlayer {
        play(url: string): Promise<void>;
        pause(): void;
        resume(): void;
        stop(): void;
        seek(position: number): void;
        getPosition(): number;
        getDuration(): number;
        setVolume(volume: number): void;
        on(event: string, callback: (data: any) => void): void;
        off(event: string, callback?: (data: any) => void): void;
    }
}

declare module '$service_proxy' {}

declare module 'pm' {}

type FalconPage<T> = {
    $falcon: Falcon,
    $root: Object,
    $pageName: string,
    $pageId: string,
    options: T,
    loadOptions: T,
    newOptions: T,
    setRootComponent: (component: any) => void,
    finish: () => void,
    $npage: {
        setSupportBack: (support: boolean) => void
        on: (eventName: string, callback: () => void) => void
        off: (eventName: string, callback: () => void) => void
        exec: (type: string, params: { command: string }, callback: (data: { errCode: number; stdout?: string; stderr?: string }) => void) => void
    }
    on: (eventName: string, callback: () => void) => void
    off: (eventName: string, callback: () => void) => void
}
