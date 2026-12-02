# Viva Questions and Model Answers

## Concepts

**What is latency and how is RTT measured?**
The delay for data to cross the network. Ping sends an ICMP Echo Request and records the time
until the Echo Reply arrives at the sender: RTT = t_reply − t_request, measured on one clock.

**Is a missing ping record the same as packet loss?**
No. A gap only means nothing was stored. Causes include a failed probe, a reply after the
timeout, or a collector/database error. Packet loss is one possible cause.

**Why not just drop missing records?**
Averages and percentiles become biased, charts and rate-of-change calculations break, and many
tools expect one value per interval.

## Interpolation

**Define interpolation versus extrapolation.**
Interpolation estimates inside the range of known x; extrapolation outside it. The app rejects
extrapolation because polynomial behaviour outside the nodes is uncontrolled.

**Why do Lagrange and Newton give the same answer?**
Uniqueness theorem: through n+1 distinct nodes there is exactly one polynomial of degree ≤ n.
Lagrange and Newton are two representations of it. In the app any difference is at the 10⁻¹⁵ level
(floating-point rounding), so they are reported as a tie.

**Then why implement both?**
They are different algorithms with different costs and properties: Newton allows adding a node
with one new coefficient and evaluates in O(n) by nested multiplication; Lagrange exposes the
weight of each measurement directly.

**What is Runge's phenomenon and how do you handle it?**
High-degree polynomials through equally spaced nodes oscillate near the interval ends. We use a
local window (default 4 nodes, cubic) and cap at 10 nodes.

**State the interpolation error formula.**
f(x) − P(x) = f⁽ⁿ⁺¹⁾(ξ)/(n+1)! · Π(x − xᵢ) for some ξ in the node interval.

**Do your methods support uneven spacing?**
Yes. Lagrange and Newton use the actual x differences. The dataset section can
generate irregular probe times.

**How do you avoid division by zero?**
Nodes closer than 10⁻¹² + 10⁻⁹·|x| are rejected as duplicates, so no denominator (xᵢ − xⱼ), no
divided-difference denominator and no hᵢ can be zero.

**Which nodes do Lagrange and Newton use?**
The k known points nearest the target with at least one on each side; ties broken
deterministically. Both methods receive the identical window.

## Data and evaluation

**How do you know the algorithm cannot see the hidden values?**
The pipeline only accepts the ObservedDataset type, whose missing rows have observedPingMs = null;
the truth lives in a separate GroundTruth map. A test overwrites all truth with −999 and the
reconstructions do not change.

**How did you evaluate accuracy?**
Artificial masking: hide known values, reconstruct from the remainder, compare with the hidden
truth, and compute MAE, RMSE and maximum absolute error in ms.

**Why RMSE as well as MAE?**
RMSE squares errors, so it penalises large errors; RMSE ≥ MAE, and a large gap indicates a few
big misses.

**Why no accuracy percentage?**
It would need an arbitrary tolerance. Errors in milliseconds are directly interpretable.

**Can you claim your estimate of a truly missing value is correct?**
No. Masking measures typical error on comparable data. A value hidden by a timeout may have been
a spike that no interpolant can recover.

**Which method was best?**
On the default dataset Lagrange and Newton tie (RMSE 0.956 ms), because they are the same polynomial.
It depends on the data; the app computes it live, which is the honest answer.

**Why are consecutive gaps harder?**
The nearest nodes are further away, so Π(x − xᵢ) grows and the estimate relies more on the
assumed shape.

## Implementation

**Why synthetic data?**
It provides exact ground truth for evaluation and a reproducible seed. The CSV importer runs the
same pipeline on real data.

**Is the packet animation a real ping?**
No — a seeded simulation of propagation, transmission and queuing delays. Real ICMP requires
privileged sockets and is listed as a future extension.

**How did you test the software?**
78 Vitest unit/component tests (numerical properties, isolation, CSV validation, metrics, the
preparation pipeline, the live-network engine, and the website's displayed numbers checked against
the algorithms) and 14 Playwright end-to-end tests (live simulation and its controls, navigation,
data flow, constructions, reduced motion, four screen widths), plus lint, type-check and a
production build. See TEST_REPORT.md.

**Are the animations just illustrations, or real calculations?**
Real. Each frame is drawn from the algorithms' output: the basis curves are the actual Lᵢ(x), the
Newton curve grows through the actual partial polynomials Pₖ, and the running MAE/RMSE are recomputed from the pairs revealed so far. Tests compare
the numbers on screen with the algorithm functions.

**Why a website rather than slides?**
Every section is interactive and recomputes from the data: an examiner can change the dataset,
the missing point, the method or the node count and see the arithmetic update. Replay buttons
re-run any construction.

**What would you add next?**
A local service for real ICMP collection, uncertainty bands for estimates, and comparison with
statistical methods such as Kalman smoothing or Gaussian-process regression.
