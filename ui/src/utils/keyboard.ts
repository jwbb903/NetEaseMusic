import * as globalModule from 'global';

let globalModuleInstance: any = null;
let pendingKeyboardResolver: ((result: TextEditResult) => void) | null = null;

function resolveGlobalCtor(): any {
    const moduleAny = globalModule as any;
    if (moduleAny && moduleAny.Global) {
        return moduleAny.Global;
    }
    if (moduleAny && moduleAny.default && moduleAny.default.Global) {
        return moduleAny.default.Global;
    }
    return null;
}

export function getGlobalModule(): any {
    if (!globalModuleInstance) {
        const GlobalCtor = resolveGlobalCtor();
        if (!GlobalCtor) {
            return null;
        }
        globalModuleInstance = new GlobalCtor();
    }
    return globalModuleInstance;
}

export interface TextEditOptions {
    text?: string;
    placeholder?: string;
    placeholderColor?: string;
    autofocus?: boolean;
    maxlength?: number;
    showCursor?: boolean;
    cursorColor?: string;
    cursorSize?: number;
    confirmButtonDisabledOnTextEmpty?: boolean;
    inputType?: string;
    multiLinesEditVisible?: boolean;
    capsLockSwitchOn?: boolean;
    enterButtonText?: string;
}

export interface TextEditResult {
    confirmed: boolean;
    text: string;
    cursorIndex: number;
}

export function buildTextEditConfig(options: TextEditOptions): TextEditOptions {
    return {
        text: options.text || '',
        placeholder: options.placeholder || '请输入内容',
        placeholderColor: options.placeholderColor || '#878A99',
        autofocus: options.autofocus !== false,
        maxlength: options.maxlength || -1,
        showCursor: options.showCursor !== false,
        cursorColor: options.cursorColor || '#FF683D',
        cursorSize: options.cursorSize || 3,
        confirmButtonDisabledOnTextEmpty: options.confirmButtonDisabledOnTextEmpty !== false,
        inputType: options.inputType || 'ZhCNPreferred',
        multiLinesEditVisible: options.multiLinesEditVisible !== false,
        capsLockSwitchOn: options.capsLockSwitchOn === true,
        enterButtonText: options.enterButtonText || '确认'
    };
}

export function resolveSystemKeyboardResult(result: TextEditResult) {
    if (pendingKeyboardResolver) {
        const resolver = pendingKeyboardResolver;
        pendingKeyboardResolver = null;
        resolver(result);
    }
}

export function openSystemKeyboard(options: TextEditOptions): Promise<TextEditResult> {
    const config = buildTextEditConfig(options);

    return new Promise((resolve) => {
        pendingKeyboardResolver = resolve;
        $falcon.navTo('softKeyboard', {
            data: config.text || '',
            config: JSON.stringify(config)
        });
    });
}
