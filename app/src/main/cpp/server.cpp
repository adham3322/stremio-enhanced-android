// Runs Node in this process until it ends. Node can start only once per process.
#include <jni.h>
#include <node.h>
#include <pthread.h>
#include <unistd.h>
#include <cstdio>
#include <string>
#include <vector>

static int out[2];

// Node prints to stdout and stderr, which Android drops: kept in a file that starts over when it grows
static void *copy_output(void *arg) {
    std::string path = *static_cast<std::string *>(arg);
    FILE *log = fopen(path.c_str(), "w");
    char buf[2048];
    ssize_t n;
    while ((n = read(out[0], buf, sizeof buf)) > 0) {
        if (log && ftell(log) > 512 * 1024) log = freopen(path.c_str(), "w", log);
        if (log) { fwrite(buf, 1, n, log); fflush(log); }
    }
    return nullptr;
}

extern "C" JNIEXPORT jint JNICALL
Java_io_github_t6fb3m59_stremioenhanced_ServerService_runNode(JNIEnv *env, jobject, jobjectArray jargs, jstring jlog) {
    const char *l = env->GetStringUTFChars(jlog, nullptr);
    static std::string log = l;
    env->ReleaseStringUTFChars(jlog, l);
    if (pipe(out) == 0) {
        setvbuf(stdout, nullptr, _IOLBF, 0);
        dup2(out[1], STDOUT_FILENO);
        dup2(out[1], STDERR_FILENO);
        pthread_t t;
        pthread_create(&t, nullptr, copy_output, &log);
        pthread_detach(t);
    }
    // Node wants its arguments next to each other in memory
    std::string block;
    std::vector<size_t> at;
    for (jsize i = 0; i < env->GetArrayLength(jargs); i++) {
        auto s = static_cast<jstring>(env->GetObjectArrayElement(jargs, i));
        const char *c = env->GetStringUTFChars(s, nullptr);
        at.push_back(block.size());
        block.append(c).push_back('\0');
        env->ReleaseStringUTFChars(s, c);
    }
    std::vector<char *> argv;
    for (size_t i : at) argv.push_back(&block[i]);
    return node::Start(static_cast<int>(argv.size()), argv.data());
}
