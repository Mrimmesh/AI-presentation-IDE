from manim import *


class CoilDemonstration(Scene):
    def construct(self):
        coil = Circle(radius=1.0, color=BLUE).rotate(PI / 2)
        magnet = Rectangle(width=1.4, height=0.45, color=RED, fill_opacity=0.7)
        label = Text("N      S", font_size=24).move_to(magnet)
        magnet_group = VGroup(magnet, label).shift(LEFT * 3)
        self.play(Create(coil), FadeIn(magnet_group))
        self.play(magnet_group.animate.shift(RIGHT * 5), run_time=2.5)
        self.wait(0.5)
