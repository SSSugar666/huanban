#include <sys/file.h>
#include <sys/stat.h>
#include <fcntl.h>
#include <unistd.h>
#include <stdio.h>

int main(int argc, char **argv) {
    if (argc != 2 || argv[1][0] != '/') return 2;
    int fd = open(argv[1], O_CREAT | O_RDWR | O_NOFOLLOW | O_CLOEXEC, 0600);
    struct stat info;
    if (fd < 0 || fstat(fd, &info) || !S_ISREG(info.st_mode) || info.st_uid != geteuid()) return 3;
    if (flock(fd, LOCK_EX | LOCK_NB)) { close(fd); return 4; }
    puts("READY"); fflush(stdout);
    char bytes[256];
    while (read(STDIN_FILENO, bytes, sizeof(bytes)) > 0) {}
    close(fd); return 0;
}
