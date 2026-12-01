#include "physical_memory.h"
#include <math.h>
#include <stdio.h>
#include <string.h>

void pm_reset_frame(PhysicalFrame *frame) {
    if (!frame) return;
    int num = frame->frame_number;
    memset(frame, 0, sizeof(*frame));
    frame->frame_number = num;
    frame->pid = -1;
    frame->vpn = -1;
    frame->is_free = true;
}

static void add_shared_pid(PhysicalFrame *frame, int pid) {
    for (int i = 0; i < frame->shared_pid_count; i++) {
        if (frame->shared_pids[i] == pid) return;
    }
    if (frame->shared_pid_count < MAX_PROCS) {
        frame->shared_pids[frame->shared_pid_count++] = pid;
    }
}

static void remove_shared_pid(PhysicalFrame *frame, int pid) {
    for (int i = 0; i < frame->shared_pid_count; i++) {
        if (frame->shared_pids[i] == pid) {
            for (int j = i; j + 1 < frame->shared_pid_count; j++) {
                frame->shared_pids[j] = frame->shared_pids[j + 1];
            }
            frame->shared_pid_count--;
            return;
        }
    }
}

bool pm_frame_has_pid(const PhysicalFrame *frame, int pid) {
    if (!frame || frame->is_free) return false;
    if (frame->pid == pid) return true;
    for (int i = 0; i < frame->shared_pid_count; i++) {
        if (frame->shared_pids[i] == pid) return true;
    }
    return false;
}

void pm_init(PhysicalMemory *pm, int frame_count, int page_size, int kernel_frames) {
    if (!pm) return;
    if (frame_count < 1) frame_count = DEFAULT_FRAME_COUNT;
    if (frame_count > MAX_FRAMES) frame_count = MAX_FRAMES;

    memset(pm, 0, sizeof(*pm));
    pm->frame_count = frame_count;
    pm->page_size = is_valid_page_size(page_size) ? page_size : DEFAULT_PAGE_SIZE;
    pm->kernel_frames_count = kernel_frames;

    for (int i = 0; i < pm->frame_count; i++) {
        pm->frames[i].frame_number = i;
        pm_reset_frame(&pm->frames[i]);
    }
    pm_reserve_kernel_frames(pm, pm->kernel_frames_count, 0);
}

void pm_reserve_kernel_frames(PhysicalMemory *pm, int count, int kernel_pid) {
    if (!pm) return;
    int limit = count < pm->frame_count ? count : pm->frame_count;
    for (int i = 0; i < limit; i++) {
        PhysicalFrame *f = &pm->frames[i];
        f->pid = kernel_pid;
        f->vpn = i;
        f->is_free = false;
        f->is_kernel = true;
        f->ref_count = 1;
        f->shared_pid_count = 0;
        add_shared_pid(f, kernel_pid);
        snprintf(f->data, sizeof(f->data), "Kernel Page %d (OS Core)", i);
    }
}

static void assign_frame(PhysicalFrame *f, int pid, int vpn, bool is_kernel, const char *data) {
    f->is_free = false;
    f->pid = pid;
    f->vpn = vpn;
    f->is_kernel = is_kernel;
    f->ref_count = 1;
    f->shared_pid_count = 0;
    add_shared_pid(f, pid);
    if (data && data[0] != '\0') {
        snprintf(f->data, sizeof(f->data), "%s", data);
    } else {
        snprintf(f->data, sizeof(f->data), "PID %d: Page %d", pid, vpn);
    }
}

int pm_allocate_frame(PhysicalMemory *pm, int pid, int vpn, bool is_kernel, const char *data) {
    if (!pm) return -1;
    for (int i = 0; i < pm->frame_count; i++) {
        if (pm->frames[i].is_free) {
            assign_frame(&pm->frames[i], pid, vpn, is_kernel, data);
            return i;
        }
    }
    return -1;
}

bool pm_allocate_specific_frame(PhysicalMemory *pm, int frame_number, int pid, int vpn, bool is_kernel, const char *data) {
    PhysicalFrame *f = pm_get_frame(pm, frame_number);
    if (!f || !f->is_free) return false;
    assign_frame(f, pid, vpn, is_kernel, data);
    return true;
}

bool pm_share_frame(PhysicalMemory *pm, int frame_number, int new_pid) {
    PhysicalFrame *f = pm_get_frame(pm, frame_number);
    if (!f || f->is_free) return false;
    f->ref_count += 1;
    add_shared_pid(f, new_pid);
    return true;
}

bool pm_decrement_ref_or_free(PhysicalMemory *pm, int frame_number, int pid) {
    PhysicalFrame *f = pm_get_frame(pm, frame_number);
    if (!f || f->is_free) return false;

    remove_shared_pid(f, pid);
    if (f->ref_count > 0) {
        f->ref_count--;
    }

    if (f->ref_count == 0) {
        pm_reset_frame(f);
        return true;
    }

    if (f->pid == pid) {
        f->pid = f->shared_pid_count > 0 ? f->shared_pids[0] : -1;
    }
    return false;
}

void pm_free_frame(PhysicalMemory *pm, int frame_number) {
    PhysicalFrame *f = pm_get_frame(pm, frame_number);
    if (f) {
        pm_reset_frame(f);
    }
}

int pm_free_process_frames(PhysicalMemory *pm, int pid, int *out_frames, int max_out) {
    if (!pm) return 0;
    int affected = 0;
    for (int i = 0; i < pm->frame_count; i++) {
        PhysicalFrame *f = &pm->frames[i];
        if (!f->is_free && pm_frame_has_pid(f, pid)) {
            pm_decrement_ref_or_free(pm, i, pid);
            if (out_frames && affected < max_out) {
                out_frames[affected] = i;
            }
            affected++;
        }
    }
    return affected;
}

PhysicalFrame *pm_get_frame(PhysicalMemory *pm, int frame_number) {
    if (!pm || frame_number < 0 || frame_number >= pm->frame_count) return NULL;
    return &pm->frames[frame_number];
}

const PhysicalFrame *pm_get_frame_const(const PhysicalMemory *pm, int frame_number) {
    if (!pm || frame_number < 0 || frame_number >= pm->frame_count) return NULL;
    return &pm->frames[frame_number];
}

bool pm_is_frame_free(const PhysicalMemory *pm, int frame_number) {
    const PhysicalFrame *f = pm_get_frame_const(pm, frame_number);
    return f ? f->is_free : false;
}

MemoryStats pm_get_stats(const PhysicalMemory *pm) {
    MemoryStats stats = {0};
    if (!pm) return stats;

    stats.total_frames = pm->frame_count;
    for (int i = 0; i < pm->frame_count; i++) {
        const PhysicalFrame *f = &pm->frames[i];
        if (f->is_free) stats.free_frames++;
        else if (f->is_kernel) stats.kernel_frames++;
        else stats.user_frames++;
    }
    stats.used_frames = stats.total_frames - stats.free_frames;
    double raw = stats.total_frames > 0
        ? ((double)stats.used_frames / (double)stats.total_frames) * 100.0
        : 0.0;
    stats.utilization_pct = round(raw * 10.0) / 10.0;
    return stats;
}
