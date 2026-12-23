"""What a night needs to start, and the run it leaves when it cannot.

night.sh runs this file when it stops before koryta_nightly has taken over,
with the step it stopped at, the exit code, and what the step said on stdin:

    .venv/bin/python src/jobs/nightly/start.py "uv sync" 2

By its path, as `-m jobs.nightly.start` would import `jobs.nightly` first, and
with it all that a night reads, any of which may be what is broken. Here only
`stores.job_runs` is needed.
"""

import shutil
import sys

from stores.job_runs import ERROR_CHARS, JobRun

#: GB free below which the night starts no step. One night writes up to about
#: 3.5: the export and the outputs named by its day (0.7), the old output a
#: rebuild keeps beside the new one (1.7 for CruUmowy) and packages after a
#: change of uv.lock (1). The rest is margin: a disk that fills up mid-night
#: leaves outputs cut short, which the next nights read.
DISK_FLOOR_GB = 5
#: GB free below which the night runs and warns: weeks ahead of the floor, as
#: the disk fills by 0.1 to 0.2 GB a night (data/nightly/README.md).
DISK_WARN_GB = 10

#: What a run failed for want of room says beside the reason.
MAKE_ROOM = (
    f"noc potrzebuje {DISK_FLOOR_GB} GB; jak zwolnić miejsce: data/nightly/README.md"
)


def disk_gb(path: str = __file__) -> tuple[float, float]:
    """What is free on the disk `path` is on - this code's, which the night
    writes to - and its size, in GB as `df -h` counts them. Rounded down to a
    tenth, so that 4.96 is under a floor of 5 and never said to be 5."""
    usage = shutil.disk_usage(path)
    free, total = (int(size / 2**30 * 10) / 10 for size in (usage.free, usage.total))
    return free, total


def free_said(gb: float) -> str:
    """As the run on /admin/procesy says it: "2,1 GB wolne"."""
    return f"{gb:.1f} GB wolne".replace(".", ",")


def no_room(free: float) -> str:
    """Why no step starts with `free` GB on the disk, or ""."""
    if free >= DISK_FLOOR_GB:
        return ""
    return f"za mało miejsca na dysku: {free_said(free)}"


def little_room(free: float) -> str:
    """The warning of a night that leaves the next `free` GB, or ""."""
    if free >= DISK_WARN_GB:
        return ""
    return f"dysk: {free_said(free)}, poniżej {DISK_FLOOR_GB} GB noc nie ruszy"


def main() -> None:
    step, code = sys.argv[1:]
    said = sys.stdin.buffer.read().decode("utf-8", "replace").strip()
    free, _ = disk_gb()
    short = no_room(free)
    stopped = f"nie ruszyła: {step} - kod wyjścia {code}"
    # The end of what it said, as much as a run keeps of an error.
    errors = [said[-ERROR_CHARS:]] if said else []
    JobRun("nightly").finish(
        "failed",
        stop_reason=short or stopped,
        errors=[stopped, *errors, MAKE_ROOM] if short else errors,
        counters={"wolne_gb": free},
        exit_code=int(code),
    )


if __name__ == "__main__":
    main()
