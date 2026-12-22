import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

time = np.linspace(0, 2 * np.pi, 300)
voltage = np.sin(time)
figure, axis = plt.subplots(figsize=(6, 2.8))
axis.plot(time, voltage, color="#176b87", linewidth=2)
axis.axhline(0, color="#555555", linewidth=0.8)
axis.set(xlabel="Time", ylabel="Induced emf", title="Changing flux produces an emf")
figure.tight_layout()
figure.savefig(os.environ["FIG_OUT"], dpi=160)
