"""README のデモ GIF を録画する時の操作手順（AI エージェントの録画スキルが読む）"""

SERVE = "dist"
SIZE = (660, 440)
COLOR_SCHEME = "dark"
END_HOLD = 0.6
MAX_MB = 5
BROWSER = {"channel": "chromium", "args": ["--enable-unsafe-webgpu"]}
ALT = {
    "README.md": "Demo: drag to attract particles, then switch presets in the WebGPU particle simulator",
    "README.ja.md": "粒子シミュレーターの操作デモ（ドラッグで引き寄せ、プリセットを切り替える）",
    "README.zh-CN.md": "粒子模拟器操作演示（拖动吸引粒子并切换预设）",
}


def prepare(demo):
    demo.page.wait_for_selector("#particle-count")
    # GIF の容量を抑えるため、粒子数を減らして録画する
    demo.page.fill("#particle-count", "10000")
    demo.page.evaluate("document.activeElement.blur()")
    demo.wait(2.5)


def run(demo):
    demo.wait(0.2)
    demo.drag((130, 300), (300, 150), seconds=1.0, after=0.2)
    demo.click('label.choice:has-text("カールノイズ")', after=0.8)
    demo.click('label.choice:has-text("群衆")', after=0.3)
    demo.click("button.panel-toggle", after=0.2)
    demo.drag((450, 150), (220, 290), seconds=1.0, after=0.5)
