<template>
    <div class="container">
        <scroller class="main-scroller" scroll-direction="vertical">
            <div class="section-card">
                <text class="section-title">搜索历史</text>
                <div class="history-tags" v-if="history.length > 0">
                    <text class="history-tag" v-for="(keyword, index) in history" :key="index" @click="openKeyword(keyword)">{{ keyword }}</text>
                    <text class="history-clear" @click="clearHistory()">清空</text>
                </div>
                <text class="section-desc" v-else>暂无搜索历史</text>
            </div>
        </scroller>
    </div>
</template>

<style lang="less" scoped>
@import url('neteaseSearchHistory.less');
</style>

<script>
import neteaseSearchHistory from './neteaseSearchHistory';
export default neteaseSearchHistory;
</script>
