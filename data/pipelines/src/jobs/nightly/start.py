"""The room a night needs on its disk to start."""

import shutil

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
