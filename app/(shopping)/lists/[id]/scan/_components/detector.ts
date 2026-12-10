// Reads barcodes from a video frame. Android Chrome has `BarcodeDetector` built
// in; iOS Safari does not, so a ZXing (WebAssembly) version of the same API is
// loaded there. Its .wasm file is served by the app: by default the library
// would fetch it from a public CDN.

export type Detector = {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
};

type Format = "ean_13" | "ean_8" | "upc_a";

type NativeDetector = {
  new (options: { formats: Format[] }): Detector;
  getSupportedFormats(): Promise<string[]>;
};

const FORMATS: Format[] = ["ean_13", "ean_8", "upc_a"];

export async function createDetector(): Promise<Detector> {
  const Native = (window as unknown as { BarcodeDetector?: NativeDetector }).BarcodeDetector;
  if (Native) {
    // Some browsers have the API but read no formats on this device.
    const supported = await Native.getSupportedFormats().catch((): string[] => []);
    if (supported.includes("ean_13")) {
      return new Native({ formats: FORMATS.filter((format) => supported.includes(format)) });
    }
  }
  const { BarcodeDetector, prepareZXingModule } = await import("barcode-detector/ponyfill");
  const wasm = new URL("zxing-wasm/reader/zxing_reader.wasm", import.meta.url).toString();
  await prepareZXingModule({
    overrides: {
      locateFile: (path: string, prefix: string) =>
        path.endsWith(".wasm") ? wasm : prefix + path,
    },
    // Fail now, with a message, rather than on every frame.
    fireImmediately: true,
  });
  return new BarcodeDetector({ formats: FORMATS });
}
