// Static asset modules are emitted by the Falcon bundler; declarations only.
declare module '*.png' {
    const url: string;
    export default url;
}
