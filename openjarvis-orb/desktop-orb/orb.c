#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdlib.h>
extern int g_file_get_contents(const char*,char**,size_t*,void*);
extern void g_free(void*);
extern void *webkit_user_script_new(const char*,int,int,const char**,const char**);
extern void webkit_user_content_manager_add_script(void*,void*);
extern void webkit_user_script_unref(void*);
void *webkit_user_content_manager_new(void){
    void *(*create)(void)=dlsym(RTLD_NEXT,"webkit_user_content_manager_new");
    void *manager=create();
    char *js=NULL;
    const char *path=getenv("OJ_ORB");
    if(path && g_file_get_contents(path,&js,NULL,NULL)){
        void *script=webkit_user_script_new(js,1,1,NULL,NULL);
        webkit_user_content_manager_add_script(manager,script);
        webkit_user_script_unref(script);
        g_free(js);
    }
    return manager;
}
