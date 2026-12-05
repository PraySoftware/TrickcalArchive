"""Verify and export the two source eye-blink transition skeletons."""
from prepare_assets import Preparer

p = Preparer(incremental=True)
for name in ['eyeblink_1', 'eyeblink_2']:
    matches = [s for s in p.spines if s['source'].endswith('/dialogue/transition/' + name + '_skeletondata')]
    if len(matches) != 1:
        raise ValueError('Missing or ambiguous transition skeleton: ' + name)
    p.spine_asset(name, matches[0])
p.save()
print('Exported two current-version eye-blink skeletons')
