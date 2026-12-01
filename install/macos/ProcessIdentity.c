#include <libproc.h>
#include <sys/proc_info.h>
#include <stdint.h>
#include <unistd.h>

int huanban_process(int pid, char *path, int capacity, uint64_t *birth) {
    struct proc_bsdinfo info = {0};
    if (pid <= 0 || proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof(info)) != sizeof(info)) return 0;
    if (info.pbi_uid != geteuid() || proc_pidpath(pid, path, capacity) <= 0) return 0;
    *birth = info.pbi_start_tvsec * 1000000ULL + info.pbi_start_tvusec;
    return 1;
}

int huanban_parent(int pid) {
    struct proc_bsdinfo info = {0};
    if (pid <= 0 || proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &info, sizeof(info)) != sizeof(info)) return 0;
    return info.pbi_uid == geteuid() ? (int)info.pbi_ppid : 0;
}
