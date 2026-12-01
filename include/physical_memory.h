#ifndef PHYSICAL_MEMORY_H
#define PHYSICAL_MEMORY_H

#include "constants.h"

typedef struct {
    int frame_number;
    int pid;                      /* Owning PID (-1 if free) */
    int vpn;                      /* Mapped VPN (-1 if free) */
    bool is_free;
    bool is_kernel;
    int ref_count;
    int shared_pids[MAX_PROCS];
    int shared_pid_count;
    char data[MAX_DATA_LEN];
} PhysicalFrame;

typedef struct {
    int frame_count;
    int page_size;
    int kernel_frames_count;
    PhysicalFrame frames[MAX_FRAMES];
} PhysicalMemory;

typedef struct {
    int total_frames;
    int free_frames;
    int used_frames;
    int kernel_frames;
    int user_frames;
    double utilization_pct;
} MemoryStats;

void pm_init(PhysicalMemory *pm, int frame_count, int page_size, int kernel_frames);
void pm_reset_frame(PhysicalFrame *frame);
void pm_reserve_kernel_frames(PhysicalMemory *pm, int count, int kernel_pid);

int pm_allocate_frame(PhysicalMemory *pm, int pid, int vpn, bool is_kernel, const char *data);
bool pm_allocate_specific_frame(PhysicalMemory *pm, int frame_number, int pid, int vpn, bool is_kernel, const char *data);
bool pm_share_frame(PhysicalMemory *pm, int frame_number, int new_pid);
bool pm_decrement_ref_or_free(PhysicalMemory *pm, int frame_number, int pid);
void pm_free_frame(PhysicalMemory *pm, int frame_number);
int pm_free_process_frames(PhysicalMemory *pm, int pid, int *out_frames, int max_out);

PhysicalFrame *pm_get_frame(PhysicalMemory *pm, int frame_number);
const PhysicalFrame *pm_get_frame_const(const PhysicalMemory *pm, int frame_number);
bool pm_is_frame_free(const PhysicalMemory *pm, int frame_number);
bool pm_frame_has_pid(const PhysicalFrame *frame, int pid);
MemoryStats pm_get_stats(const PhysicalMemory *pm);

#endif /* PHYSICAL_MEMORY_H */
