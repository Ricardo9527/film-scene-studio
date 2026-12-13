import { type Seed } from './seed';
export type Fields = Record<string, unknown>;
export interface Camera {
  intrinsics: { width: number; height: number; fx: number; fy: number; cx: number; cy: number };
  extrinsics: { position: number[]; quaternion: number[]; coordinateSystem?: string };
}
export interface Frame {
  label: string;
  image: string;
  depth: string;
  confidence?: string;
  linear?: string;
  camera: Camera;
  bounds: number[];
  focusDistance: number;
  source?: string;
}
export interface Target {
  id: string;
  camera: Camera;
  status: string;
}
export interface ResultImage {
  label: string;
  path: string;
}
export interface SessionView {
  textImages?: TextHistory;
  cloud?: Progress;
  prompt?: string;
  adopted?: string[];
  settings?: RenderSettings;
  id: string;
  name: string;
  token: string;
  frames: Frame[];
  hidden: number[];
  targets: Target[];
  results: ResultImage[];
  cameraState?: Fields;
  format: string;
  scene: string;
  hasSplat: boolean;
  showSplat: boolean;
}
export interface ProjectView {
  writable?: boolean;
  token?: string;
  name: string;
  filename: string;
  sessions: { id: string; name: string; tool: string; updatedAt?: string; cover?: string }[];
  last?: string;
}
export interface Draft {
  id: string;
  pose?: Fields;
  hidden?: number[];
  cameras?: { id: string; camera: Camera }[];
}
export const formats: Record<string, [number, number]> = {
  '16:9': [1280, 720],
  '4:3': [960, 720],
  '3:4': [528, 704],
  '9:16': [720, 1280],
};
export interface Progress {
  id: string;
  kind: 'pose' | 'render' | 'caption' | 'text';
  phase: string;
  error?: string;
  operation?: string;
  running: boolean;
  finished?: boolean;
  cancelled?: boolean;
  target?: Camera;
}
export interface RenderSettings {
  prompt: string;
  seed: Seed;
  locked: boolean;
  enhance: boolean;
}
export interface ImportInput {
  format: string;
  name: string;
  crop: string;
  position: number[];
  caption: boolean;
}
export interface TextRequest {
  prompt: string;
  format: string;
  count: number;
}
export interface Selection {
  version: string;
  index: number;
}
export interface Candidate {
  original: string;
  assetID?: string;
  promptUsed?: string;
}
export interface TextVersion {
  id: string;
  request: TextRequest;
  operationID?: string;
  promptUsed?: string;
  resolvedCandidates?: Candidate[];
  candidates?: Candidate[];
  failure?: string;
  terminal: boolean;
}
export interface TextHistory {
  versions: TextVersion[];
  selected?: Selection;
  accepted?: Selection;
}
export interface PhotoCrop {
  position: number[];
  crop: string;
}
export interface DirectoryEntry {
  name: string;
  path: string;
  recent: boolean;
}
export interface ProjectIndex {
  directory: string;
  entries: DirectoryEntry[];
  error?: string;
  custom: boolean;
}
export interface Desktop {
  handoff(token: string, index: number): Promise<any>;
  library(action: 'scan' | 'change' | 'reset' | 'reveal'): Promise<ProjectIndex>;
  manage(action: string, data?: any): Promise<ProjectView | null>;
  source(): Promise<string>;
  intake(files: Uint8Array[]): Promise<string[]>;
  preview(id: string): Promise<{ url: string; pose?: Fields } | null>;
  finish(token: string, draft: Draft, preview?: string): Promise<ProjectView>;
  importAsset(token: string, bytes?: Uint8Array, name?: string): Promise<boolean>;
  dropped(name: string, bytes: Uint8Array): Promise<ProjectView | null>;
  scene(token: string, action: string, data?: any): Promise<any>;
  onScene(callback: (token: string, p: any) => void): () => void;
  video(token: string, action: string, data?: any): Promise<any>;
  onVideo(callback: (token: string, p: any) => void): () => void;
  replace(token: string, action: string, data?: any): Promise<any>;
  onReplace(callback: (token: string, p: any) => void): () => void;
  renderBatch(token: string, action: string, data?: any): Promise<any>;
  onRender(callback: (token: string, p: any) => void): () => void;
  usage(token: string, action: string, data?: any): Promise<any>;
  onUsage(callback: (token: string, p: any) => void): () => void;
  references(token: string, action: string, data?: any): Promise<any>;
  splats(token: string, action: string, data?: any): Promise<any>;
  createFromAsset(kind: 'references' | 'splats', append?: boolean): Promise<ProjectView | null>;
  onSplat(callback: (token: string, p: any) => void): () => void;
  onOpen(callback: (path: string) => void): () => void;
  takeOpen(): Promise<string | undefined>;
  openSystem(path: string): Promise<ProjectView | null>;
  choosePhotos(): Promise<string[]>;
  stageCrop(url: string, crop: PhotoCrop): Promise<void>;
  createMulti(name: string, format: string, urls: string[], append?: boolean): Promise<ProjectView | null>;
  createText(name: string, request: TextRequest, append?: boolean): Promise<ProjectView | null>;
  text(token: string, request: TextRequest): Promise<void>;
  selectText(token: string, selection: Selection): Promise<void>;
  acceptText(token: string, selection: Selection, input: ImportInput): Promise<void>;
  key(action: 'status' | 'save' | 'remove' | 'test', key?: string): Promise<boolean>;
  choosePhoto(): Promise<string | null>;
  create(input: ImportInput, append?: boolean): Promise<ProjectView | null>;
  work(drafts: Draft[]): Promise<ProjectView | null>;
  render(token: string, target: Camera, hidden: number[], settings: RenderSettings): Promise<void>;
  task(token: string, action: 'resume' | 'cancel'): Promise<void>;
  adopt(token: string, path: string, enabled: boolean): Promise<void>;
  edit(token: string, draft: Draft): Promise<void>;
  onProgress(callback: (session: string, progress: Progress) => void): () => void;
  recent(): Promise<string[]>;
  open(recent?: string): Promise<ProjectView | null>;
  session(id: string): Promise<SessionView>;
  save(drafts: Draft[]): Promise<string | null>;
  exportImage(token: string, path: string): Promise<string | null>;
}
