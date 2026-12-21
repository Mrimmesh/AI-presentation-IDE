import matplotlib.pyplot as plt

labels = ["Blank canvas", "Clear structure"]
friction = [82, 28]

fig, ax = plt.subplots(figsize=(8, 4.5), layout="constrained")
ax.barh(labels, friction, color=["#536158", "#c7f36b"])
ax.set_xlabel("Starting friction (illustrative)")
ax.set_title("Structure makes the first step easier")
ax.spines[["top", "right", "left"]].set_visible(False)
ax.grid(axis="x", alpha=0.2)
plt.show()
