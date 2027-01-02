"""Whether two of the night's checks fit in the machine's memory at once.

Each check is one process on one core. The pipeline tests take longer than the
output checks and the invariants together, so those two run beside the tests,
one at a time (`Night.run_checks`), where the memory allows it.

A process the kernel kills for want of memory takes the night with it: systemd
stops the unit, and nothing goes up that day. So the room is counted before two
start, with what each may come to hold, and watched while they run.
"""

from collections.abc import Collection

#: GB each check may come to hold: what it held at most over the outputs and the
#: export of 2027-01-01 (8.0, 8.9 and 2.2) and a quarter more. The reprocess held
#: 17.6 by itself on the night's machine on 2026-10-05.
CHECK_GB = {"tests": 10.0, "outputs": 11.0, "invariants": 3.0}

#: GB that stay free while two checks run. With less, the one beside the tests
#: is stopped, and runs again once they are over.
SPARE_GB = 4.0

#: Seconds between two looks at it.
LOOK_S = 1.0


def available_gb(path: str = "/proc/meminfo") -> float:
    """What a process could still take without the machine swapping, in GB; 0
    when the kernel does not say, which leaves the checks one after another."""
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) / (1 << 20)
    except (OSError, ValueError):
        pass
    return 0.0


def why_not_two(first: str, beside: Collection[str]) -> str:
    """Why no check of `beside` may run while `first` does, or ""."""
    need = CHECK_GB[first] + max(CHECK_GB[name] for name in beside) + SPARE_GB
    free = available_gb()
    return f"{free:.0f} GB free, two need {need:.0f}" if free < need else ""
