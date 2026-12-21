import plotly.graph_objects as go

fig = go.Figure(go.Scatter(
    x=[0, 1, 2, 3],
    y=[0.2, 0.55, 0.72, 1.0],
    mode="lines+markers",
    line={"color": "#c7f36b", "width": 4},
    marker={"size": 10},
))
fig.update_layout(
    title="Make room for the idea",
    template="plotly_dark",
    xaxis_title="Iteration",
    yaxis_title="Clarity",
    showlegend=False,
)
fig.show()
