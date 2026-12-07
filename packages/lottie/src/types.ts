export interface LottieHandle {
  readonly x: ReadonlyArray<number>;
  readonly y: ReadonlyArray<number>;
}

export interface LottieKeyframe<T> {
  readonly t: number;
  readonly s: T;
  readonly o?: LottieHandle;
  readonly i?: LottieHandle;
  readonly h?: 1;
  readonly to?: ReadonlyArray<number>;
  readonly ti?: ReadonlyArray<number>;
}

export type LottieScalar =
  | { readonly a: 0; readonly k: number }
  | { readonly a: 1; readonly k: ReadonlyArray<LottieKeyframe<readonly [number]>> };

export type LottieVec2 =
  | { readonly a: 0; readonly k: readonly [number, number] }
  | { readonly a: 1; readonly k: ReadonlyArray<LottieKeyframe<readonly [number, number]>> };

export type LottieVec3 =
  | { readonly a: 0; readonly k: readonly [number, number, number] }
  | { readonly a: 1; readonly k: ReadonlyArray<LottieKeyframe<readonly [number, number, number]>> };

export type LottieColor =
  | { readonly a: 0; readonly k: readonly [number, number, number, number] }
  | { readonly a: 1; readonly k: ReadonlyArray<LottieKeyframe<readonly [number, number, number, number]>> };

export interface LottieGradientColors {
  readonly p: number;
  readonly k:
    | { readonly a: 0; readonly k: ReadonlyArray<number> }
    | { readonly a: 1; readonly k: ReadonlyArray<LottieKeyframe<ReadonlyArray<number>>> };
}

export interface LottieBezier {
  readonly c: boolean;
  readonly v: ReadonlyArray<readonly [number, number]>;
  readonly i: ReadonlyArray<readonly [number, number]>;
  readonly o: ReadonlyArray<readonly [number, number]>;
}

export type LottieShapeProp =
  | { readonly a: 0; readonly k: LottieBezier }
  | { readonly a: 1; readonly k: ReadonlyArray<LottieKeyframe<readonly [LottieBezier]>> };

export interface LottieTransform {
  readonly o: LottieScalar;
  readonly r: LottieScalar;
  readonly p: LottieVec3;
  readonly a: LottieVec3;
  readonly s: LottieVec3;
}

export interface LottieMask {
  readonly inv: boolean;
  readonly mode: "a";
  readonly pt: LottieShapeProp;
  readonly o: LottieScalar;
  readonly x: LottieScalar;
  readonly nm: string;
}

export interface LottieRectShape {
  readonly ty: "rc";
  readonly d: 1;
  readonly s: LottieVec2;
  readonly p: LottieVec2;
  readonly r: LottieScalar;
  readonly nm: string;
}

export interface LottieEllipseShape {
  readonly ty: "el";
  readonly d: 1;
  readonly s: LottieVec2;
  readonly p: LottieVec2;
  readonly nm: string;
}

export interface LottiePathShape {
  readonly ty: "sh";
  readonly d: 1;
  readonly ks: LottieShapeProp;
  readonly nm: string;
}

export interface LottieFillShape {
  readonly ty: "fl";
  readonly c: LottieColor;
  readonly o: LottieScalar;
  readonly r: 1;
  readonly nm: string;
}

export interface LottieGradientFillShape {
  readonly ty: "gf";
  readonly t: 1 | 2;
  readonly s: LottieVec2;
  readonly e: LottieVec2;
  readonly g: LottieGradientColors;
  readonly o: LottieScalar;
  readonly r: 1;
  readonly h?: LottieScalar;
  readonly a?: LottieScalar;
  readonly nm: string;
}

export interface LottieStrokeShape {
  readonly ty: "st";
  readonly c: LottieColor;
  readonly o: LottieScalar;
  readonly w: LottieScalar;
  readonly lc: 1;
  readonly lj: 1;
  readonly ml: 10;
  readonly nm: string;
}

export interface LottieShapeTransform {
  readonly ty: "tr";
  readonly p: LottieVec2;
  readonly a: LottieVec2;
  readonly s: LottieVec2;
  readonly r: LottieScalar;
  readonly o: LottieScalar;
  readonly sk: LottieScalar;
  readonly sa: LottieScalar;
  readonly nm: string;
}

export interface LottieShapeGroup {
  readonly ty: "gr";
  readonly it: ReadonlyArray<LottieShapeItem>;
  readonly nm: string;
  readonly np: number;
  readonly cix: 2;
}

export type LottieShapeItem =
  | LottieRectShape
  | LottieEllipseShape
  | LottiePathShape
  | LottieFillShape
  | LottieGradientFillShape
  | LottieStrokeShape
  | LottieShapeTransform
  | LottieShapeGroup;

export interface LottieTextDocument {
  readonly s: number;
  readonly f: string;
  readonly t: string;
  readonly j: 2;
  readonly tr: 0;
  readonly lh: number;
  readonly ls: 0;
  readonly fc: readonly [number, number, number];
}

export interface LottieTextData {
  readonly d: { readonly k: ReadonlyArray<{ readonly t: number; readonly s: LottieTextDocument }> };
  readonly p: Readonly<Record<string, never>>;
  readonly m: { readonly g: 1; readonly a: LottieVec2 };
  readonly a: ReadonlyArray<never>;
}

interface LottieLayerBase {
  readonly ddd: 0;
  readonly ind: number;
  readonly nm: string;
  readonly sr: 1;
  readonly ks: LottieTransform;
  readonly ao: 0;
  readonly ip: number;
  readonly op: number;
  readonly st: 0;
  readonly bm: 0;
  readonly parent?: number;
}

export interface LottiePrecompLayer extends LottieLayerBase {
  readonly ty: 0;
  readonly refId: string;
  readonly w: number;
  readonly h: number;
  readonly hasMask?: boolean;
  readonly masksProperties?: ReadonlyArray<LottieMask>;
}

export interface LottieImageLayer extends LottieLayerBase {
  readonly ty: 2;
  readonly refId: string;
}

export interface LottieNullLayer extends LottieLayerBase {
  readonly ty: 3;
}

export interface LottieShapeLayer extends LottieLayerBase {
  readonly ty: 4;
  readonly shapes: ReadonlyArray<LottieShapeItem>;
}

export interface LottieTextLayer extends LottieLayerBase {
  readonly ty: 5;
  readonly t: LottieTextData;
}

export type LottieLayer =
  | LottiePrecompLayer
  | LottieImageLayer
  | LottieNullLayer
  | LottieShapeLayer
  | LottieTextLayer;

export interface LottieImageAsset {
  readonly id: string;
  readonly w: number;
  readonly h: number;
  readonly u: string;
  readonly p: string;
  readonly e: 0 | 1;
}

export interface LottiePrecompAsset {
  readonly id: string;
  readonly nm: string;
  readonly fr: number;
  readonly layers: ReadonlyArray<LottieLayer>;
}

export type LottieAsset = LottieImageAsset | LottiePrecompAsset;

export interface LottieFont {
  readonly fName: string;
  readonly fFamily: string;
  readonly fStyle: string;
  readonly ascent: number;
}

export interface LottieAnimation {
  readonly v: "5.7.4";
  readonly fr: number;
  readonly ip: number;
  readonly op: number;
  readonly w: number;
  readonly h: number;
  readonly nm: string;
  readonly ddd: 0;
  readonly assets: ReadonlyArray<LottieAsset>;
  readonly layers: ReadonlyArray<LottieLayer>;
  readonly fonts?: { readonly list: ReadonlyArray<LottieFont> };
}
