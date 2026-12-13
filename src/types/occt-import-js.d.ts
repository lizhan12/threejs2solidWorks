declare module 'occt-import-js' {
  export interface OcctImportParams {
    linearUnit?: 'millimeter' | 'centimeter' | 'meter' | 'inch' | 'foot';
    linearDeflectionType?: 'bounding_box_ratio' | 'absolute_value';
    linearDeflection?: number;
    angularDeflection?: number;
  }

  export interface OcctMesh {
    name?: string;
    color?: [number, number, number];
    attributes: {
      position: { array: number[] };
      normal?: { array: number[] };
    };
    index?: { array: number[] };
  }

  export interface OcctImportResult {
    success: boolean;
    meshes?: OcctMesh[];
    root?: unknown;
  }

  export interface OcctModule {
    ReadBrepFile(content: Uint8Array, params?: OcctImportParams | null): OcctImportResult;
    ReadStepFile(content: Uint8Array, params?: OcctImportParams | null): OcctImportResult;
    ReadIgesFile(content: Uint8Array, params?: OcctImportParams | null): OcctImportResult;
  }

  const factory: (moduleArg?: Record<string, unknown>) => Promise<OcctModule>;
  export default factory;
}

declare module 'occt-import-js/dist/occt-import-js.wasm?url' {
  const url: string;
  export default url;
}
