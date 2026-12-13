/** Decodes an audio file to mono float PCM at `sampleRate` through ffmpeg. */
export declare function decodeAudioFile(audioPath: string, sampleRate: number): Promise<Float32Array>;
/** Checks the file exists and returns an ffmpeg binary that runs (PATH first, then ffmpeg-static). */
export declare function resolveFfmpeg(audioPath: string): Promise<string>;
