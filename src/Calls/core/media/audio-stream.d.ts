// Made by Rabbit Xmd · Mr Rabbit. Don't claim this code.
export interface AudioStreamOptions {
    sampleRate?: number;
    chunkSamples?: number;
    bufferSeconds?: number;
    ffmpegBin?: string;
}

export interface AudioStream {
    readonly sampleRate: number;
    readonly chunkSamples: number;
    /** A frame of samples; `null` while waiting for data, `undefined` once the file has ended. The array is reused. */
    pull(out?: Float32Array): Float32Array | null | undefined;
    /** Resolves once a frame is buffered, or the file ends or fails. */
    ready(): Promise<void>;
    readonly finished: boolean;
    stats(): { bufferedBytes: number; peakBufferedBytes: number; maxBufferedBytes: number };
    close(): void;
}

export declare function openAudioStream(path: string, options?: AudioStreamOptions): Promise<AudioStream>;
