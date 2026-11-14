import { defineComponent } from 'vue';
import { applyAudioDevice, detectBluetoothAudioDevice, setBluetoothAudioPolicy, BluetoothAudioDevice } from '../utils/bluetoothAudio';

export type BluetoothAudioPromptOptions = {
    name?: string;
    description?: string;
    mac?: string;
};

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<BluetoothAudioPromptOptions>,
            device: null as BluetoothAudioDevice | null,
            statusText: ''
        };
    },
    async mounted() {
        const options = this.$page.options || {};
        if (options.name) {
            this.device = {
                name: options.name,
                description: options.description || options.name,
                isBluetooth: true,
                mac: options.mac
            };
        } else {
            this.device = await detectBluetoothAudioDevice();
        }
        if (!this.device) {
            this.showStatus('未检测到蓝牙耳机');
        }
    },
    methods: {
        showStatus(msg: string) {
            this.statusText = msg;
            setTimeout(() => {
                if (this.statusText === msg) this.statusText = '';
            }, 1400);
        },
        async acceptBluetoothAudio(asDefault: boolean = false) {
            if (!this.device) return;
            await applyAudioDevice(this.device.name);
            if (asDefault) await setBluetoothAudioPolicy('always');
            this.showStatus(asDefault ? '已设为默认蓝牙输出' : '已切换到蓝牙输出');
            setTimeout(() => { $falcon.back(); }, 450);
        },
        async rejectBluetoothAudio(asDefault: boolean = false) {
            await applyAudioDevice('default');
            if (asDefault) await setBluetoothAudioPolicy('never');
            this.showStatus(asDefault ? '以后保持默认输出' : '已保持默认输出');
            setTimeout(() => { $falcon.back(); }, 450);
        }
    }
});
