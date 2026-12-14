/** A toggle descriptor for the framework settings screen. */
export declare function performanceSetting(value?: boolean): {
    readonly id: "setting:showPerformance";
    readonly type: "toggle";
    readonly label: "性能信息";
    readonly detail: "显示实时帧率（FPS）、平均帧时间（毫秒）和渲染分辨率。";
    readonly labels: readonly ["关闭", "开启"];
    readonly value: boolean;
};
/** Sample once per rendered frame, independently of simulation speed and dt clamping. */
export declare class PerformanceMeter {
    private start;
    private frames;
    private text;
    reset(): void;
    sample(width: number, height: number, now?: number): string;
}
