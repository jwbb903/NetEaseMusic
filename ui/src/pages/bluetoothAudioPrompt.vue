<template>
    <div class="container">
        <div class="header">
            <text class="header-title">检测到蓝牙耳机</text>
        </div>
        <div class="content-card">
            <text class="device-title">{{ device ? device.description : '正在检测蓝牙音频设备...' }}</text>
            <text class="device-desc">{{ device ? device.name : '请确认耳机已配对并连接' }}</text>
            <div class="action-row">
                <text class="action-primary" @click="acceptBluetoothAudio(false)">切换</text>
                <text class="action-btn" @click="rejectBluetoothAudio(false)">不用</text>
                <text class="action-btn" @click="acceptBluetoothAudio(true)">默认切换</text>
                <text class="action-btn" @click="rejectBluetoothAudio(true)">默认不用</text>
            </div>
        </div>
        <div class="toast-bar" v-if="statusText">
            <text class="toast-msg">{{ statusText }}</text>
        </div>
    </div>
</template>

<style lang="less" scoped>
@import url('bluetoothAudioPrompt.less');
</style>

<script>
import bluetoothAudioPrompt from './bluetoothAudioPrompt';
export default bluetoothAudioPrompt;
</script>
