import templates from "virtual:templates";
export default {
    load(_dir: string, name: string): string {
        const html = (templates as Record<string, string>)[name];
        if (html === undefined) throw new Error(`No template called ${name}`);
        return html;
    },
    clear() {},
};
