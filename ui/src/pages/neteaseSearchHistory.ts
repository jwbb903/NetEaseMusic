import { defineComponent } from 'vue';
import { storage } from '../utils/musicService';

const SEARCH_HISTORY_KEY = 'music_search_history';

export default defineComponent({
    data() {
        return {
            $page: {} as FalconPage<{}>,
            history: [] as string[]
        };
    },
    async mounted() {
        const data = await storage.get(SEARCH_HISTORY_KEY);
        this.history = Array.isArray(data) ? data : [];
    },
    methods: {
        openKeyword(keyword: string) {
            $falcon.navTo('neteaseSearch', { keyword });
        },
        async clearHistory() {
            this.history = [];
            await storage.set(SEARCH_HISTORY_KEY, []);
        }
    }
});
