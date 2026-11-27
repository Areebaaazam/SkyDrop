# Payload evaluation

SkyDrop estimates payload mass with JavaScript k-nearest neighbors (KNN). For a draft, the model filters eligible examples to the same specimen type and at least one shared endpoint. It ranks matches by endpoints, normalized planned distance and container type when available. The estimate is the similarity-weighted median of the closest two to five matches. The panel shows matching records and their payload range.

Eligible training records are operator-created simulations with a feasible plan, confirmed receipt at the intended lab and no recorded incident, recovery or review. Prepared demos, Stress Lab and benchmark runs do not train the model. Nine opt-in synthetic examples substitute for operator history and do not enter the dashboard's evaluation of operator records.

## Synthetic holdouts

The [evaluation script](../scripts/intelligence-evaluation.mjs) creates five isolated synthetic receipts and scores three chronological holdouts using records already completed before each target. The baseline uses the median payload of earlier eligible same-specimen records.

| Method | Mean absolute error |
| --- | ---: |
| Median baseline | **0.1233 kg** |
| KNN | 0.1367 kg |

The median baseline had lower error. Three synthetic holdouts cannot establish accuracy on operator or real-world data or a general advantage for either method. The in-app operator dashboard reports no error metric until it has at least two scoreable holdouts.

## Operator confirmation

With fewer than two eligible matches, the operator enters payload manually; the baseline is not an automatic fallback. Applying a suggestion copies values to the draft. The operator confirms the current values before registration, then evaluates and dispatches separately. Temperature and vibration thresholds come from configured defaults or an explicitly saved specimen-and-lab profile. They are not learned from telemetry or validated clinical predictions.

Reproduce with `node scripts/intelligence-evaluation.mjs`. See the [freeze evidence](../FREEZE.md#payload-evidence) and [model details](../INTELLIGENCE.md).
