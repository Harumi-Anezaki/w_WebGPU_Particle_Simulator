export interface CameraView {
  /** 視点の向き（ラジアン） */
  readonly yaw: number;
  readonly pitch: number;
  /** 自動でゆっくり揺れる幅（ラジアン） */
  readonly yawSway: number;
  readonly pitchSway: number;
  /** 画面の縦横比によらず、必ず収める範囲 */
  readonly halfWidth: number;
  readonly halfHeight: number;
}

type Vector = readonly [number, number, number];

const HALF_FOV_TAN = Math.tan((40 / 2) * (Math.PI / 180));
/** 距離 1 にある長さ 1 の物が、画面の高さ 2 に対してどれだけの大きさに見えるか */
export const FOCAL_LENGTH = 1 / HALF_FOV_TAN;
const NEAR = 0.05;
const FAR = 50;

/** 原点を見つめるカメラ。操作はドラッグ（引力・斥力）に譲り、視点は自動で揺れるだけにする */
export class Camera {
  /** 列優先。奥行きは 0〜1（WebGPU の範囲で、WebGL2 の -1〜1 にも収まる） */
  readonly viewProj = new Float32Array(16);
  #right: Vector = [1, 0, 0];
  #up: Vector = [0, 1, 0];
  #distance = 1;
  #aspect = 1;

  update(view: CameraView, time: number, aspect: number): void {
    const yaw = view.yaw + view.yawSway * Math.sin(time * 0.11);
    const pitch = view.pitch + view.pitchSway * Math.sin(time * 0.07);
    const [sinYaw, cosYaw] = [Math.sin(yaw), Math.cos(yaw)];
    const [sinPitch, cosPitch] = [Math.sin(pitch), Math.cos(pitch)];

    const forward: Vector = [-sinYaw * cosPitch, -sinPitch, -cosYaw * cosPitch];
    this.#right = [cosYaw, 0, -sinYaw];
    this.#up = [-sinYaw * sinPitch, cosPitch, -cosYaw * sinPitch];
    this.#aspect = aspect;
    this.#distance = Math.max(view.halfHeight / HALF_FOV_TAN, view.halfWidth / (HALF_FOV_TAN * aspect));

    const depthScale = FAR / (FAR - NEAR);
    const depthOffset = -NEAR * depthScale;
    for (let axis = 0; axis < 3; axis++) {
      const column = axis * 4;
      this.viewProj[column] = (FOCAL_LENGTH / aspect) * this.#right[axis]!;
      this.viewProj[column + 1] = FOCAL_LENGTH * this.#up[axis]!;
      this.viewProj[column + 2] = depthScale * forward[axis]!;
      this.viewProj[column + 3] = forward[axis]!;
    }
    this.viewProj[12] = 0;
    this.viewProj[13] = 0;
    this.viewProj[14] = depthScale * this.#distance + depthOffset;
    this.viewProj[15] = this.#distance;
  }

  /** 画面上の位置（-1〜1）を、原点を通り画面に平行な面の上の座標へ変換する */
  unproject(x: number, y: number): Vector {
    const halfHeight = HALF_FOV_TAN * this.#distance;
    const alongRight = x * halfHeight * this.#aspect;
    const alongUp = y * halfHeight;
    return [
      this.#right[0] * alongRight + this.#up[0] * alongUp,
      this.#right[1] * alongRight + this.#up[1] * alongUp,
      this.#right[2] * alongRight + this.#up[2] * alongUp,
    ];
  }
}
