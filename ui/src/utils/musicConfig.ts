import * as db from './db';

export interface MusicConfig {
    neteaseApiBase: string;
}

const MUSIC_CONFIG_KEY = 'music_config';

const DEFAULT_CONFIG: MusicConfig = {
    neteaseApiBase: 'https://example.com'
};

class MusicConfigManager {
    private config: MusicConfig | null = null;
    private listeners: ((config: MusicConfig) => void)[] = [];

    async load(): Promise<MusicConfig> {
        if (this.config) {
            return this.config;
        }
        const saved = await db.get<MusicConfig>(MUSIC_CONFIG_KEY);
        if (saved) {
            this.config = { ...DEFAULT_CONFIG, ...saved };
        } else {
            this.config = { ...DEFAULT_CONFIG };
        }
        return this.config;
    }

    async save(config: Partial<MusicConfig>): Promise<boolean> {
        if (!this.config) {
            await this.load();
        }
        this.config = { ...this.config!, ...config };
        const success = await db.set(MUSIC_CONFIG_KEY, this.config);
        if (success) {
            this._notifyListeners();
        }
        return success;
    }

    get(): MusicConfig {
        if (!this.config) {
            return { ...DEFAULT_CONFIG };
        }
        return this.config;
    }

    onConfigChange(callback: (config: MusicConfig) => void): () => void {
        this.listeners.push(callback);
        return () => {
            const idx = this.listeners.indexOf(callback);
            if (idx !== -1) {
                this.listeners.splice(idx, 1);
            }
        };
    }

    private _notifyListeners() {
        if (this.config) {
            this.listeners.forEach(cb => cb(this.config!));
        }
    }
}

export const musicConfig = new MusicConfigManager();
