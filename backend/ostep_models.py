"""Runnable C++ teaching models for OSTEP chapters."""

PREFIX = r'''#include <algorithm>
#include <iostream>
#include <string>
#include <vector>
#include <cstdlib>
#include <deque>
#include <set>
#include <array>

#define EVENT(title, detail) std::cout << __LINE__ << '\t' << (title) << '\t' << (detail) << '\n'

int main(int argc, char **argv) {
    if (argc != 3) return 1;
    int count = std::atoi(argv[1]);
    int variant = std::atoi(argv[2]);
'''
SUFFIX = '\n    return 0;\n}\n'

MODELS = {
    4: r'''    std::string state = "ready";
    EVENT("Created", "State: " + state);
    for (int burst = 1; burst <= count; ++burst) {
        state = "running";
        EVENT("CPU burst", "Burst " + std::to_string(burst) + ": " + state);
        if (variant && burst < count) {
            state = "blocked, then ready";
            EVENT("I/O", "State: " + state);
        }
    }
    state = "exited";
    EVENT("Exit", "State: " + state);''',
    5: r'''    int parent = 1, child = 2;
    std::string image = "parent image";
    EVENT("Fork", "Parent " + std::to_string(parent) + " creates child " + std::to_string(child));
    image = "new program";
    EVENT("Exec", "Child image: " + image);
    EVENT(variant ? "Independent" : "Wait", variant ? "Parent proceeds independently" : "Parent collects exit code " + std::to_string(count));''',
    6: r'''    std::string mode = "user";
    EVENT("Dispatch", "Enter " + mode + " mode");
    EVENT("Execute", "User instructions: " + std::to_string(count));
    mode = "kernel";
    EVENT(variant ? "Timer interrupt" : "System call", "Enter " + mode + " mode");
    mode = "user";
    EVENT("Resume", "Return to " + mode + " mode");''',
    7: r'''    struct Job { std::string name; int duration; };
    std::vector<Job> jobs = {{"A", count}, {"B", 3}, {"C", 5}};
    if (variant == 1) std::stable_sort(jobs.begin(), jobs.end(),
        [](const Job &a, const Job &b) { return a.duration < b.duration; });
    int clock = 0;
    for (const Job &job : jobs) {
        clock += job.duration;
        EVENT("Finish " + job.name, "Completion " + std::to_string(clock));
    }''',
    8: r'''    struct Job { char name; int remaining; int level; };
    std::vector<Job> jobs = {{'A', count + 2, 0}, {'B', 3, 0}};
    std::deque<int> queues[2] = {{0, 1}, {}};
    int clock = 0, quantum = variant + 1;
    while (!queues[0].empty() || !queues[1].empty()) {
        int level = queues[0].empty() ? 1 : 0;
        int index = queues[level].front(); queues[level].pop_front();
        Job &job = jobs[index];
        int used = std::min(job.remaining, quantum * (level + 1));
        job.remaining -= used; clock += used;
        EVENT(std::string("Run ") + job.name, "Priority " + std::to_string(level) + ", t=" + std::to_string(clock) + ", remaining=" + std::to_string(job.remaining));
        if (job.remaining) { job.level = 1; queues[1].push_back(index); }
    }''',
    9: r'''    unsigned seed = 42; int wins[2] = {0, 0}; double pass[2] = {0, 0};
    for (int turn = 0; turn < 8; ++turn) {
        seed = seed * 1664525u + 1013904223u;
        int ticket = seed % (count + 4);
        int winner = variant ? (pass[0] <= pass[1] ? 0 : 1) : (ticket < count ? 0 : 1);
        ++wins[winner]; pass[winner] += winner == 0 ? 100.0 / count : 25.0;
        EVENT(std::string("Run ") + (winner ? "B" : "A"), "Allocations A=" + std::to_string(wins[0]) + ", B=" + std::to_string(wins[1]));
    }''',
    10: r'''    int load[2] = {0, 0};
    EVENT("Initial queues", "Both cores have empty queues");
    for (int job = 0; job < count; ++job) {
        int core = variant ? 0 : (load[0] <= load[1] ? 0 : 1);
        ++load[core];
        EVENT("Assign job " + std::to_string(job + 1), "Core 0=" + std::to_string(load[0]) + ", core 1=" + std::to_string(load[1]));
    }''',
    13: r'''    int address = count * 16, base = variant ? 8000 : 4000;
    EVENT("Virtual address", "Address " + std::to_string(address));
    int physical = base + address;
    EVENT("Translate", "Physical address " + std::to_string(physical));''',
    14: r'''    std::vector<int> pages(count, 0);
    EVENT("Allocate", "Allocated " + std::to_string(pages.size()) + " model pages");
    if (!variant) {
        for (int &page : pages) page = 1;
        EVENT("Touch", "Touched " + std::to_string(pages.size()) + " model pages");
    }
    pages.clear();
    EVENT("Release", "Remaining model pages: " + std::to_string(pages.size()));''',
    15: r'''    int address = count * 16, base = variant ? 2000 : 1000, bound = 96;
    EVENT("Virtual address", "Address " + std::to_string(address));
    if (address >= bound) EVENT("Protection fault", "Address exceeds bound " + std::to_string(bound));
    else EVENT("Relocate", "Physical address " + std::to_string(base + address));''',
    16: r'''    int offset = count * 16, base = variant ? 4000 : 1000, limit = 80;
    EVENT("Select segment", "Base " + std::to_string(base) + ", limit " + std::to_string(limit));
    if (offset >= limit) EVENT("Protection fault", "Offset " + std::to_string(offset) + " is outside segment");
    else EVENT("Translate", "Physical address " + std::to_string(base + offset));''',
    17: r'''    std::vector<int> holes = {8, 4, 6};
    EVENT("Free list", "Free blocks 8, 4, 6; request " + std::to_string(count));
    int chosen = -1;
    for (int i = 0; i < static_cast<int>(holes.size()); ++i)
        if (holes[i] >= count && (chosen < 0 || (variant && holes[i] < holes[chosen]))) chosen = i;
    if (chosen < 0) EVENT("Allocation fails", "No free block fits");
    else { int size = holes[chosen]; holes[chosen] -= count;
        EVENT("Split block", "Selected " + std::to_string(size) + ", remainder " + std::to_string(holes[chosen])); }''',
    18: r'''    int address = count * 7, page = address / 16, offset = address % 16;
    std::array<int, 4> mapping = variant ? std::array<int, 4>{1, 3, 0, 2} : std::array<int, 4>{3, 0, 2, 1};
    EVENT("Split address", "VPN " + std::to_string(page) + ", offset " + std::to_string(offset));
    EVENT("Page-table lookup", "Physical address " + std::to_string(mapping[page] * 16 + offset));''',
    19: r'''    std::deque<int> tlb; int hits = 0;
    EVENT("Initial TLB", "Two-entry TLB starts empty");
    for (int index = 0; index < count; ++index) {
        int page = variant ? index : index % 2;
        auto found = std::find(tlb.begin(), tlb.end(), page);
        bool hit = found != tlb.end();
        if (hit) { ++hits; tlb.erase(found); }
        else if (tlb.size() == 2) tlb.pop_front();
        tlb.push_back(page);
        EVENT("Page " + std::to_string(page), std::string(hit ? "Hit" : "Miss") + "; hits " + std::to_string(hits));
    }''',
    20: r'''    std::set<int> tables;
    EVENT("Page mappings", "Map " + std::to_string(count) + " pages");
    for (int page = 0; page < count; ++page) tables.insert((variant ? page * 8 : page) / 8);
    EVENT("Allocate tables", "One directory and " + std::to_string(tables.size()) + " second-level tables");''',
    21: r'''    bool present = variant == 0;
    EVENT("Lookup", "Page " + std::to_string(count) + (present ? " is resident" : " is on disk"));
    if (!present) {
        EVENT("Page fault", "Read page from disk into a frame");
        present = true;
        EVENT("Retry", present ? "Page table updated; instruction retries" : "Not present");
    } else EVENT("Access", "Use the resident frame");''',
    22: r'''    std::deque<char> frames; int faults = 0;
    for (char page : std::string("ABCADAB")) {
        auto found = std::find(frames.begin(), frames.end(), page);
        bool hit = found != frames.end();
        if (!hit) { ++faults; if (frames.size() == static_cast<size_t>(count)) frames.pop_front(); frames.push_back(page); }
        else if (variant) { frames.erase(found); frames.push_back(page); }
        std::string state(frames.begin(), frames.end());
        EVENT(std::string("Page ") + page, std::string(hit ? "Hit" : "Fault") + "; frames " + state + "; faults " + std::to_string(faults));
    }''',
    23: r'''    std::deque<int> resident, free_list;
    EVENT("Working set", "Resident limit " + std::to_string(count));
    for (int page = 1; page <= count + 2; ++page) {
        if (resident.size() == static_cast<size_t>(count)) {
            int old = resident.front(); resident.pop_front();
            if (variant) free_list.push_back(old);
            EVENT("Reclaim", "Evicted page " + std::to_string(old) + "; free-list size " + std::to_string(free_list.size()));
        }
        resident.push_back(page);
        EVENT("Reference", "Resident page " + std::to_string(page));
    }''',
    26: r'''    int counter = count;
    EVENT("Initial value", "Counter " + std::to_string(counter));
    if (!variant) {
        int first = counter, second = counter;
        EVENT("Both load", "Both threads read " + std::to_string(first));
        counter = first + 1; counter = second + 1;
        EVENT("Both store", "Counter " + std::to_string(counter) + "; one update lost");
    } else {
        int first = counter; counter = first + 1;
        EVENT("Thread 1", "Counter " + std::to_string(counter));
        int second = counter; counter = second + 1;
        EVENT("Thread 2", "Counter " + std::to_string(counter));
    }''',
    27: r'''    bool joinable = !variant;
    std::string state = "running";
    EVENT("Create thread", "Worker state: " + state + "; work units " + std::to_string(count));
    state = "finished";
    EVENT(joinable ? "Join" : "Detach", joinable ? "Parent waits until " + state : "Detached worker releases resources when " + state);''',
    28: r'''    bool locked = false;
    if (!locked) locked = true;
    EVENT("Acquire", locked ? "A owns lock" : "Lock free");
    EVENT("Contend", variant ? "B spins while A owns the lock" : "B waits while A owns the lock");
    locked = false;
    if (!locked) locked = true;
    EVENT("Release and acquire", locked ? "B owns lock" : "Lock free");''',
    29: r'''    std::deque<int> queue;
    for (int item = 0; item < count; ++item) queue.push_back(item);
    EVENT("Enqueue", "Queue length " + std::to_string(queue.size()));
    int item = queue.front(); queue.pop_front();
    EVENT("Dequeue", "Removed " + std::to_string(item) + "; length " + std::to_string(queue.size()) + (variant ? "; separate locks model" : "; single lock model"));''',
    30: r'''    bool ready = false;
    EVENT("Check predicate", ready ? "Ready" : "Queue empty");
    if (!ready) EVENT("Wait", "Consumer waits while holding no mutex");
    if (variant) {
        EVENT("Spurious wake", "An if check can continue without rechecking the predicate");
    } else {
        if (!ready) EVENT("Spurious wake", "While loop sees the predicate is still false and waits again");
        ready = true;
        EVENT("Notify", ready ? "Producer provides work; predicate is true" : "Not ready");
    }''',
    31: r'''    int permits = variant ? 1 : count;
    EVENT("Initialize", "Permits " + std::to_string(permits));
    while (permits > 0) {
        --permits;
        EVENT("Acquire", "Permits remaining " + std::to_string(permits));
    }
    EVENT("Contend", "Wait until a permit is released");
    ++permits;
    EVENT("Post", "Permits " + std::to_string(permits));''',
    32: r'''    std::string first_a = "L1", first_b = variant ? "L1" : "L2";
    EVENT("First locks", "A requests " + first_a + "; B requests " + first_b);
    bool circular_wait = first_a != first_b;
    EVENT("Second locks", circular_wait ? "A waits for L2; B waits for L1: deadlock" : "Shared lock order prevents circular wait");''',
    33: r'''    int clock = 0;
    EVENT("Request A", "I/O begins at t=" + std::to_string(clock));
    if (!variant) {
        clock += count;
        EVENT("Completion", "A completes at t=" + std::to_string(clock));
        EVENT("Request B", "B runs at t=" + std::to_string(clock));
    } else {
        EVENT("Request B", "B runs at t=" + std::to_string(clock));
        clock += count;
        EVENT("Completion", "A completes at t=" + std::to_string(clock));
    }''',
}


def model_source(chapter):
    if type(chapter) is not int or chapter not in MODELS:
        raise ValueError('C++ model is unavailable for this chapter.')
    return PREFIX + MODELS[chapter] + SUFFIX